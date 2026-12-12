import { createClient } from "@supabase/supabase-js";
import { educatorLoginEmail, isSectionLogin, requireMailbox } from './section-logins';
import { requireStrongPassword } from "./account-password";

import { requireEnrollment } from "./enrollment";
import { openGooglePopup } from "./google-oauth";

const authStorageKey = "linguakids.react.auth";
const recoveryStorageKey = authStorageKey + ".tab-recovery";
const googleRoleKey = "linguakids.react.google-role";
const googleLoginError = "Google sign-in did not finish. Use the Google email you registered with in LinguaKids.";
const verifyEmailMessage = "Please verify your email address before logging in.";
const emailCallbackPaths = new Set(["/auth/callback", "/auth/confirm", "/auth/recover", "/confirm-email"]);
const callbackParameters = ["auth", "code", "type", "token_hash", "access_token", "refresh_token",
  "expires_at", "expires_in", "token_type", "sb_flow_id", "reset_state", "error", "error_code", "error_description"];

export function createRepository(config) {
  if (!config.SUPABASE_URL || !config.SUPABASE_PUBLISHABLE_KEY)
    throw new Error(
      "The public connection settings are missing. Open LinguaKids using its launcher.",
    );
  const callbackUrl = new URL(window.location.href);
  const fragment = callbackUrl.hash.slice(1);
  const queryStart = fragment.indexOf("?");
  const hashPath = fragment.startsWith("/") ? fragment.slice(0, queryStart === -1 ? undefined : queryStart) : "";
  const hashQuery = queryStart === -1 ? "" : fragment.slice(queryStart + 1);
  const legacyFragment = /^\/(?:code|token_hash|access_token|error|error_code|type)=/u.test(hashPath);
  const callbackHash = new URLSearchParams(legacyFragment ? fragment.slice(1) : hashPath ? hashQuery : fragment);
  const callbackParam = name => callbackUrl.searchParams.get(name) || callbackHash.get(name);
  const callbackPage = emailCallbackPaths.has(callbackUrl.pathname) || emailCallbackPaths.has(hashPath);
  const googleCallback = callbackParam("auth") === "google";
  const authCode = callbackParam("code");
  const recoveryRedirect = callbackParam("auth") === "recovery";
  const recoveryState = callbackParam("reset_state");
  const authLinkType = callbackParam("type") || (recoveryRedirect || hashPath === "/reset-password" ? "recovery" : "");
  const authLinkError = callbackParam("error") || callbackParam("error_code");
  const tokenHash = callbackParam("token_hash");
  const implicitEmailToken = ["email", "signup", "recovery"].includes(authLinkType)
    ? callbackHash.get("access_token") : null;
  let resolvingEmailLink = Boolean(googleCallback || authCode || authLinkError || tokenHash ||
    implicitEmailToken || callbackPage || recoveryRedirect || ["email", "signup"].includes(authLinkType));
  let initialization;
  let recoveryRequestClient;
  let recoveryClient;
  let recoverySession;
  const client = createClient(
    config.SUPABASE_URL,
    config.SUPABASE_PUBLISHABLE_KEY,
    {
      auth: {
        flowType: "pkce",
        detectSessionInUrl: false,
        persistSession: true,
        autoRefreshToken: true,
        storageKey: authStorageKey,
      },
    },
  );
  const listeners = new Set();
  let state = { session: null, recovery: false, error: null };
  const marker = "linguakids.react.recovery";
  const readMarker = (session) => {
    try {
      const value = JSON.parse(sessionStorage.getItem(marker));
      return value?.user === session?.user?.id && value?.expires > Date.now();
    } catch {
      return false;
    }
  };
  function markRecovery(session) {
    sessionStorage.setItem(marker, JSON.stringify({
      user: session.user.id,
      expires: Date.now() + 3600000,
    }));
  }
  function recoveryAuth() {
    recoveryClient ??= createClient(config.SUPABASE_URL, config.SUPABASE_PUBLISHABLE_KEY, {
      auth: {
        detectSessionInUrl: false,
        autoRefreshToken: false,
        persistSession: true,
        storage: sessionStorage,
        storageKey: recoveryStorageKey,
      },
    });
    return recoveryClient;
  }
  // A confirmation link can mint a temporary session. Publish only the final
  // state after it is signed out, or identified as a password recovery session.
  client.auth.onAuthStateChange((event, session) => {
    if (event === "PASSWORD_RECOVERY" && session) markRecovery(session);
    if (event === "SIGNED_OUT") sessionStorage.removeItem(marker);
    if (resolvingEmailLink || recoverySession) return;
    const recovery = Boolean(session && readMarker(session));
    state = {session, recovery, recoveryEmail: recovery ? session.user.email : null, error: null};
    listeners.forEach((listener) => listener(state));
  });
  const unwrap = async (promise) => {
    const { data, error } = await promise;
    if (error) throw error;
    return data;
  };
  async function clearLocalLinkSession(authClient = client, storage = localStorage, storageKey = authStorageKey) {
    try {
      await unwrap(authClient.auth.signOut({ scope: "local" }));
    } catch {
      storage.removeItem(storageKey);
    }
  }
  async function exchangeGoogleCode(code, role) {
    try {
      const {data, error} = await client.auth.exchangeCodeForSession(code);
      if (error) throw new Error(googleLoginError);
      const {session, user} = data;
      if (!session || !user?.email_confirmed_at || !user.identities?.some(identity => identity.provider === "google")) {
        throw new Error(googleLoginError);
      }
      const account = await lookupProfile(session.user.id);
      if (!account) throw new Error("Register with email and verify it before using Google sign-in.");
      if (account.status !== "active") throw new Error("This account is suspended. Contact your administrator.");
      if (!["educator", "parent"].includes(account.role) || (role === "educator" && account.role !== "educator")) {
        throw new Error(role === "educator"
          ? "Use a registered educator account here."
          : "Use a registered parent or educator account here.");
      }
      await rpc("record_account_event", {p_event:"session_started"});
      return {session, role:account.role};
    } catch (error) {
      await clearLocalLinkSession();
      throw error;
    }
  }
  async function finishEmailConfirmation(account, browserBound = false) {
    if (browserBound && account?.email_confirmed_at) {
      const confirmed = await lookupProfile(account.id).catch(() => null);
      if (confirmed?.role === "parent" && confirmed.status === "active") {
        return {type:"parent-confirmed"};
      }
    }
    await clearLocalLinkSession();
    return account?.email_confirmed_at
      ? {type:"confirmed", email:account.email}
      : {type:"link-error"};
  }
  async function recoveryRequest(path, body) {
    const response = await fetch(`/api/password-recovery/${path}`, {
      method: "POST",
      headers: {"Content-Type":"application/json"},
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(18000),
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.detail || "Email delivery is currently unavailable. Contact your administrator for help.");
    return data;
  }
  async function resolveEmailLink() {
    if (googleCallback) {
      const role = sessionStorage.getItem(googleRoleKey);
      sessionStorage.removeItem(googleRoleKey);
      if (authLinkError || !authCode) return {type:"google-error", role, message:googleLoginError};
      try {
        const account = await exchangeGoogleCode(authCode, role);
        return {type:"google", role:account.role};
      } catch (error) {
        return {type:"google-error", role, message:error instanceof Error ? error.message : googleLoginError};
      }
    }
    const linkError = { type: authLinkType === "recovery" ? "recovery-error" : "link-error" };
    if (authLinkError) return linkError;
    if (recoveryRedirect && recoveryState && authCode) {
      const credentials = await recoveryRequest("complete", {code:authCode, state:recoveryState});
      const {data, error} = await recoveryAuth().auth.setSession(credentials);
      if (error || !data.session) return linkError;
      recoverySession = data.session;
      await clearLocalLinkSession();
      return null;
    }
    if (tokenHash) {
      if (!["email", "signup", "recovery"].includes(authLinkType)) return linkError;
      const verificationClient = authLinkType === "recovery" ? recoveryAuth() : createClient(
        config.SUPABASE_URL, config.SUPABASE_PUBLISHABLE_KEY, {
          auth: {
            detectSessionInUrl: false,
            persistSession: false,
            autoRefreshToken: false,
            storageKey: authStorageKey + ".email-confirmation",
          },
        },
      );
      const { data, error } = await verificationClient.auth.verifyOtp({ token_hash: tokenHash, type: authLinkType });
      if (error || !data.session) return linkError;
      if (authLinkType === "recovery") {
        recoverySession = data.session;
        await clearLocalLinkSession();
        return null;
      }
      return finishEmailConfirmation(data.user);
    }
    if (implicitEmailToken) {
      // A URL label cannot prove that Supabase issued an implicit session for recovery.
      // Cross-browser password reset uses a one-time recovery token verified by Supabase.
      if (authLinkType === "recovery") return linkError;
      const {data, error} = await client.auth.getUser(implicitEmailToken);
      if (error || !data.user?.email_confirmed_at) return linkError;
      return finishEmailConfirmation(data.user);
    }
    if (!authCode) return linkError;
    const { data, error } = await client.auth.exchangeCodeForSession(authCode);
    if (error || !data.session) return linkError;
    if (data.redirectType === "recovery" || readMarker(data.session)) {
      markRecovery(data.session);
      return null;
    }
    return finishEmailConfirmation(data.user, true);
  }
  function cleanEmailLink() {
    const url = new URL(window.location.href);
    for (const param of callbackParameters) {
      url.searchParams.delete(param);
      callbackHash.delete(param);
    }
    if (emailCallbackPaths.has(url.pathname)) url.pathname = "/";
    if (callbackPage || legacyFragment || hashPath === "/reset-password") url.hash = "/";
    else if (hashPath) url.hash = callbackHash.size ? `${hashPath}?${callbackHash}` : hashPath;
    else url.hash = "";
    window.history.replaceState(window.history.state, "", url);
  }
  const emailRequest = async promise => {
    try { return await unwrap(promise); }
    catch(error) {
      const code=error?.code ?? error?.error_code;
      if(['email_address_not_authorized','email_provider_disabled','email_send_failed','unexpected_failure','hook_timeout','hook_timeout_after_retry'].includes(code))
        throw new Error('Email delivery is currently unavailable. Contact your administrator for help.');
      if(['over_email_send_rate_limit','over_request_rate_limit'].includes(code) || error?.status===429)
        throw new Error('Too many email requests. Wait a few minutes before trying again.');
      if(error?.name==='AuthRetryableFetchError')
        throw new Error('Cannot reach the email service. Check your internet connection and try again.');
      throw error;
    }
  };
  const rpc = (name, parameters = {}) => unwrap(client.rpc(name, parameters));
  const lookupProfile = (id, accountClient = client) => unwrap(
    accountClient.from("profiles")
      .select("id,email,name,role,status,school_name,grade_levels,account_kind,teacher_approved_at,registered_grade")
      .eq("id", id)
      .maybeSingle(),
  );
  const profile = async session => {
    if (!session?.user?.email_confirmed_at) return null;
    await rpc("claim_initial_administrator").catch(() => {});
    return lookupProfile(session.user.id);
  };
  async function api(path, body, { student = false, signal } = {}) {
    const headers = {};
    if (!student) {
      const { data, error } = await client.auth.getSession();
      if (error) throw error;
      if (!data.session) throw new Error("Log in to continue.");
      headers.Authorization = `Bearer ${data.session.access_token}`;
    }
    if (body && !(body instanceof FormData))
      headers["Content-Type"] = "application/json";
    const response = await fetch(`${config.API_BASE_URL || ""}${path}`, {
      method: body ? "POST" : "GET",
      headers,
      body:
        body instanceof FormData
          ? body
          : body
            ? JSON.stringify(body)
            : undefined,
      signal:
        signal || AbortSignal.timeout(body instanceof FormData ? 80000 : 30000),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok)
      throw new Error(
        typeof data.detail === "string"
          ? data.detail
          : `Request failed (${response.status}).`,
      );
    return data;
  }
  async function studentRpc(name, parameters, token) {
    // A separate fetch deliberately excludes the adult client's JWT.
    const response = await fetch(`${config.SUPABASE_URL}/rest/v1/rpc/${name}`, {
      method: "POST",
      headers: {
        apikey: config.SUPABASE_PUBLISHABLE_KEY,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ p_token: token, ...parameters }),
      signal: AbortSignal.timeout(25000),
    });
    if (response.status === 204) return null;
    const data = await response.json().catch(error => {
      if (response.ok) throw error;
      return {};
    });
    if (!response.ok)
      throw Object.assign(
        new Error(data.message || "Ask your educator to reopen your profile."),
        { code: data.code, status: response.status },
      );
    return data;
  }
  return {
    client,
    config,
    rpc,
    profile,
    api,
    async speechAudio(text, language, studentToken, signal, natural = false) {
      const headers = { 'Content-Type': 'application/json' };
      if (!studentToken && state.session?.access_token)
        headers.Authorization = `Bearer ${state.session.access_token}`;
      const endpoint = `${config.API_BASE_URL || ''}/v1/ai/${studentToken ? 'student-speak' : 'speak'}`;
      const requestSignal = signal && AbortSignal.any ? AbortSignal.any([signal, AbortSignal.timeout(27000)]) : signal || AbortSignal.timeout(27000);
      const options = {
        method: 'POST', headers,
        body: JSON.stringify({ text, language, ...(natural ? { natural: true } : {}), ...(studentToken ? { student_token: studentToken } : {}) }),
        signal: requestSignal,
      };
      let response = await fetch(endpoint, options);
      if ([502, 503, 504].includes(response.status) && !requestSignal.aborted) {
        await response.body?.cancel().catch(() => {});
        await new Promise(resolve => setTimeout(resolve, 600));
        response = await fetch(endpoint, options);
      }
      if (!response.ok) {
        const detail = (await response.json().catch(() => ({}))).detail;
        throw Object.assign(new Error(typeof detail === 'string' ? detail : 'Speech is temporarily unavailable.'), {
          status: response.status,
          retryAfter: response.headers.get('Retry-After'),
        });
      }
      return response.blob();
    },
    async recordingAudio(archive,id){
      const {data,error}=await client.auth.getSession();if(error)throw error;if(!data.session)throw new Error('Log in to continue.');
      const response=await fetch(`${config.API_BASE_URL||''}/v1/offline/recordings/${encodeURIComponent(archive)}/${encodeURIComponent(id)}/audio`,{headers:{Authorization:`Bearer ${data.session.access_token}`}});
      if(!response.ok)throw new Error('The private recording could not be loaded.');return response.blob();
    },
    async downloadCollectionArchive(id){
      const {data,error}=await client.auth.getSession();if(error)throw error;if(!data.session)throw new Error('Log in to continue.');
      const response=await fetch(`${config.API_BASE_URL||''}/v1/offline/archives/${encodeURIComponent(id)}/download`,{headers:{Authorization:`Bearer ${data.session.access_token}`}});
      if(!response.ok)throw new Error('Private backup could not be downloaded. Keep the original local ZIP.');
      const url=URL.createObjectURL(await response.blob()),a=document.createElement('a');a.href=url;a.download='LinguaKids-private-backup.zip';a.click();setTimeout(()=>URL.revokeObjectURL(url),30000);
    },
    async health() {
      const response = await fetch(`${config.API_BASE_URL || ""}/health`, {
        signal: AbortSignal.timeout(6000),
      });
      if (!response.ok)
        throw new Error("The learning service is not responding.");
      const value = await response.json();
      return value.status === "ok";
    },
    studentRpc,
    unwrap,
    initialize() {
      initialization ??= (async () => {
        let emailCallback;
        if (resolvingEmailLink) {
          try {
            emailCallback = await resolveEmailLink();
          } catch {
            emailCallback = { type: authLinkType === "recovery" ? "recovery-error" : "link-error" };
          } finally {
            cleanEmailLink();
            resolvingEmailLink = false;
          }
        }
        if (!emailCallback && !recoverySession && sessionStorage.getItem(recoveryStorageKey)) {
          const { data } = await recoveryAuth().auth.getSession();
          recoverySession = data.session;
        }
        const { data, error } = await client.auth.getSession();
        const session = recoverySession || emailCallback?.type === "confirmed" ? null : data.session;
        const recovering = recoverySession ?? (session && readMarker(session) ? session : null);
        state = {session, recovery: Boolean(recovering), recoveryEmail: recovering?.user.email, error, emailCallback};
        return state;
      })();
      return initialization;
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    async suspendAdultForStudent(){
      // Keep only the separately scoped child token on a handed-over browser.
      // Local scope leaves the teacher's other devices signed in.
      const {error}=await client.auth.signOut({scope:'local'});
      if(error)throw new Error('Teacher sign-out could not be confirmed. Retry before handing this device to the learner.');
    },
    async signInWithGoogle(signal, role = "learning-adult") {
      const redirect = new URL(config.AUTH_REDIRECT_URL || window.location.origin);
      redirect.hash = "";
      redirect.searchParams.set("auth", "google");
      const options = {redirectTo:redirect.href, queryParams:{prompt:"select_account"}};
      const popup = openGooglePopup(redirect);
      if (!popup) {
        sessionStorage.setItem(googleRoleKey, role);
        try {
          await unwrap(client.auth.signInWithOAuth({provider:"google", options}));
        } catch (error) {
          sessionStorage.removeItem(googleRoleKey);
          throw error;
        }
        return;
      }
      try {
        const {url} = await unwrap(client.auth.signInWithOAuth({provider:"google", options:{...options, skipBrowserRedirect:true}}));
        if (!url) throw new Error("Could not open Google sign-in. Please try again.");
        const callback = await popup.complete(url, signal);
        if (!callback) return;
        if (callback.failed || !callback.code) throw new Error("Google sign-in did not finish. You can try again.");

        resolvingEmailLink = true;
        let account;
        try {
          account = await exchangeGoogleCode(callback.code, role);
        } finally {
          resolvingEmailLink = false;
        }
        state = {session:account.session, recovery:false, error:null, emailCallback:{type:"google", role:account.role}};
        listeners.forEach(listener => listener(state));
      } finally {
        popup.close();
      }
    },
    async signIn(email, password, role) {
      if(role === 'administrator' && isSectionLogin(email))
        throw new Error('This section login has been removed. Use an active account email.');
      const loginEmail = ['educator', 'learning-adult'].includes(role) ? educatorLoginEmail(email) : email.trim();
      let result;
      try {
        result = await unwrap(
          client.auth.signInWithPassword({ email: loginEmail, password }),
        );
      } catch (error) {
        const code = error?.code ?? error?.error_code;
        if (error?.status === 429) {
          throw new Error('Too many login attempts. Wait a few minutes before trying again.');
        }
        if (error?.name === 'AuthRetryableFetchError') {
          throw new Error('Cannot reach the login service. Check your internet connection and try again.');
        }
        if (code === 'email_not_confirmed') throw new Error(verifyEmailMessage);
        throw error;
      }
      try {
        if (!result.session?.user?.email_confirmed_at) throw new Error(verifyEmailMessage);
        const user = await profile(result.session);
        if (!user) throw new Error("No LinguaKids profile is linked to this login. Register with email first.");
        const permitted = role === "learning-adult"
          ? ["educator", "parent"].includes(user.role)
          : !role || user.role === role;
        if (user.status !== "active" || !permitted) {
          throw new Error(
            user.status !== "active"
              ? "This account is suspended. Contact your administrator."
              : role === "learning-adult" ? "Use a parent or educator account on this page."
                : `Use an ${role} account on this page.`,
          );
        }
        await rpc("record_account_event", { p_event: "session_started" });
        return user;
      } catch (error) {
        await client.auth.signOut({ scope: "local" });
        throw error;
      }
    },
    async signOut() {
      await rpc("record_account_event", { p_event: "session_ended" }).catch(() => {});
      await unwrap(client.auth.signOut({ scope: "local" }));
    },
    register({ name, email, password, grade_levels, signup_role, student_name }) {
      requireMailbox(email);
      const setupInvite=config.ADMIN_SETUP_EMAIL && email.trim().toLowerCase()===config.ADMIN_SETUP_EMAIL.toLowerCase();
      if (!setupInvite) requireEnrollment({grade_levels, signup_role, student_name});
      name = (name || "").trim();
      if (!name || name.length > 160) throw new Error("Enter your full name (up to 160 characters).");
      requireStrongPassword(password);
      return emailRequest(
        client.auth.signUp({
          email: email.trim(),
          password,
          options: {
            emailRedirectTo: config.AUTH_REDIRECT_URL || window.location.origin,
            data: {
              name, grade_levels,
              ...(setupInvite ? {} : {signup_role}),
              ...(!setupInvite && signup_role === "parent" ? {student_name} : {}),
            },
          },
        }),
      ).then(async result => {
        if (result.session) {
          await clearLocalLinkSession();
          throw new Error("Email verification is unavailable. Contact your administrator for help.");
        }
        return { confirmationRequested: Boolean(result.user?.identities?.length) };
      });
    },
    resetEmail(email) {
      requireMailbox(email);
      if (config.SERVER_PASSWORD_RECOVERY) return recoveryRequest("request", {email:email.trim()});
      const redirect = new URL(config.AUTH_REDIRECT_URL || window.location.origin);
      redirect.hash = "";
      redirect.searchParams.set("auth", "recovery");
      // Mail apps can open the link in a different browser from the reset request.
      recoveryRequestClient ??= createClient(config.SUPABASE_URL, config.SUPABASE_PUBLISHABLE_KEY, {
        auth: {
          flowType: "implicit",
          persistSession: false,
          autoRefreshToken: false,
          detectSessionInUrl: false,
          storageKey: authStorageKey + ".recovery-request",
        },
      });
      return emailRequest(recoveryRequestClient.auth.resetPasswordForEmail(email.trim(), {
        redirectTo: redirect.href,
      }));
    },
    resend(email) {
      requireMailbox(email);
      return emailRequest(
        client.auth.resend({
          type: "signup",
          email: email.trim(),
          options: {
            emailRedirectTo: config.AUTH_REDIRECT_URL || window.location.origin,
          },
        }),
      );
    },
    async updatePassword(password) {
      if (!state.recovery) throw new Error("Open your password reset link before choosing a new password.");
      requireStrongPassword(password);
      const passwordClient = recoverySession ? recoveryAuth() : client;
      const account = (recoverySession ?? state.session)?.user;
      const resetAccount = account && (await lookupProfile(account.id, passwordClient).catch(() => null) ?? {email:account.email});
      await unwrap(passwordClient.auth.updateUser({ password }));
      if (recoverySession) {
        await clearLocalLinkSession(passwordClient, sessionStorage, recoveryStorageKey);
        recoverySession = null;
        sessionStorage.removeItem(recoveryStorageKey);
      }
      await clearLocalLinkSession();
      sessionStorage.removeItem(marker);
      if (state.session || state.recovery) {
        state = {session:null, recovery:false, recoveryEmail:null, error:null};
        listeners.forEach(listener => listener(state));
      }
      return resetAccount;
    },
    async snapshot() {
      const value = await rpc("workspace_snapshot");
      if (!["materials", "records", "children", "attempts", "educators", "models"]
        .every(key => Array.isArray(value?.[key])))
        throw new Error("Your workspace could not be loaded. Try again or contact your administrator.");
      
      // Fetch model status from backend to check both environment and database
      try {
        const modelStatus = await api("/v1/model-status");
        value.model_status = modelStatus;
      } catch {
        // If model-status endpoint fails, fall back to database active_model
        value.model_status = value.active_model 
          ? { available: false, runtime_checked: false, source: "database", version: value.active_model.version, name: value.active_model.name }
          : { available: false, source: null, version: null };
      }
      
      return value;
    },
    async record(id) {
      return unwrap(client.from("workspace_records").select("*").eq("id", id).single());
    },
    async loadTable(name, order = "created_at") {
      if (name === "audit_logs")
        return unwrap(
          client
            .from(name)
            .select("*")
            .order(order, { ascending: false })
            .limit(200),
        );
      const rows = [];
      for (let offset = 0; ; offset += 500) {
        const page = await unwrap(
          client
            .from(name)
            .select("*")
            .order(order, { ascending: false })
            .range(offset, offset + 499),
        );
        rows.push(...page);
        if (page.length < 500) return rows;
      }
    },
    async saveTable(name, data, id) {
      return unwrap(
        id
          ? client.from(name).update(data).eq("id", id)
          : client.from(name).insert(data),
      );
    },
    preferences: (id) =>
      unwrap(
        client
          .from("educator_preferences")
          .select("*")
          .eq("educator_id", id)
          .maybeSingle(),
      ),
    savePreferences: (id, values) =>
      unwrap(
        client
          .from("educator_preferences")
          .upsert({educator_id:id, ...values}, {onConflict:"educator_id"})
          .select("locale,text_scale,reduced_motion,muted")
          .single(),
      ),
  };
}
