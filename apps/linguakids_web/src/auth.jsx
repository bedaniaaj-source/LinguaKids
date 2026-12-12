import {EnrollmentFields, readEnrollment} from "./enrollment";
import {GoogleContinue} from "./google-continue";
import { AuthPage } from "./AuthPage";
import { authPath, entryRole } from "./account-entry";
import { uiText, useUiLanguage } from "./i18n";
import { useEffect, useState } from "react";
import {
  Link,
  Navigate,
  useLocation,
  useNavigate,
  useSearchParams,
} from "react-router-dom";
import { useApp } from "./context";
import { Button, Field, Notice, Password, Icon, useAction } from "./ui";
import { grades, homeFor } from "./domain";
import { isSectionLogin, requireMailbox } from './section-logins';
import { passwordMinimum, requireStrongPassword } from "./account-password";
import { PasswordRequirements } from "./password-requirements";

const onlineParentRegistration = 'https://linguakids-production-588cfc6c.up.railway.app/#/register?role=parent';

function useEmailCooldown() {
  const [until, setUntil] = useState(0);
  const [now, setNow] = useState(0);
  const seconds = Math.max(0, Math.ceil((until - now) / 1000));
  useEffect(() => {
    if (!seconds) return;
    const timer = setTimeout(() => setNow(Date.now()), 1000);
    return () => clearTimeout(timer);
  }, [seconds, now]);
  return [seconds, () => {
    const start = Date.now();
    setNow(start);
    setUntil(start + 60_000);
  }];
}

export function AuthLayout(props) {
  const { repository } = useApp();
  return <AuthPage {...props} installAvailable={!repository.collection}/>;
}

export function Login({ admin = false }) {
  useUiLanguage();
  const { repository, user, setUser, authError, setAuthError, locked, unlock } = useApp(),
    navigate = useNavigate(),
    location = useLocation();
  const [params] = useSearchParams();
  const showModes = !admin && !repository.collection;
  const role = entryRole(params);
  const educatorEntry = showModes && params.get("role") === "educator";
  const reauthenticate = showModes && (educatorEntry || params.get("reauth") === "1");
  const family = !admin && (params.get("mode") === "family" || params.get("role") === "parent");
  const [email, setEmail] = useState(() => typeof location.state?.educatorLogin === 'string' ? location.state.educatorLogin : ""),
    [password, setPassword] = useState(""),
    [sent, setSent] = useState(false);
  const [resendIn, startResendCooldown] = useEmailCooldown();
  const action = useAction();
  useEffect(() => {
    if (
      !reauthenticate && !locked && user?.status === "active" &&
      (admin ? user.role === "administrator" : ["educator", "parent"].includes(user.role))
    )
      navigate(homeFor(user), { replace: true });
  }, [user, admin, reauthenticate, locked, navigate]);
  async function submit(e) {
    e.preventDefault();
    const fields = new FormData(e.currentTarget);
    const login = String(fields.get("username") ?? "").trim();
    const submittedPassword = String(fields.get("password") ?? "");
    setEmail(login);
    setPassword(submittedPassword);
    setAuthError("");
    await action.run(async () => {
      if (!login || !submittedPassword)
        throw new Error("Enter your email and password.");
      if (!admin && !isSectionLogin(login) && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/u.test(login))
        throw new Error("Enter your complete email address.");
      const requiredRole = admin ? "administrator" : educatorEntry ? "educator" : "learning-adult";
      const profile = admin && locked
        ? await unlock(login, submittedPassword, requiredRole)
        : await repository.signIn(login, submittedPassword, requiredRole);
      setUser(profile);
      navigate(homeFor(profile));
    });
  }
  return (
    <AuthLayout
      mode={showModes ? "login" : undefined}
      title={admin ? uiText("Administrator login") : family ? uiText("Learn at home") : uiText("Welcome back to LinguaKids")}
      subtitle={
        admin
          ? "Manage your LinguaKids learning community."
          : uiText(family ? "Sign in with your parent account to open your child’s missions on this phone." : "Sign in as a parent or educator.")
      }
      support={<>
        {!showModes && <Link to={admin ? "/login" : "/admin-login"}>
          {admin ? uiText("Parent or educator login") : uiText("Administrator login")}
        </Link>}
        {email && <button type="button" className="text-button"
          disabled={action.busy || resendIn > 0 || isSectionLogin(email)}
          onClick={() => action.run(async () => {
            requireMailbox(email);
            await repository.resend(email.trim());
            startResendCooldown();
            setSent(true);
          })}>{resendIn ? uiText("Resend in {0}s", [resendIn]) : uiText("Resend confirmation email")}</button>}
      </>}
    >
      {location.state?.passwordReset && <Notice>{uiText("Your password has been changed. Log in with your new password.")}</Notice>}
      {location.state?.emailConfirmed && <Notice>{uiText("Your email is verified. Log in with the password you chose.")}</Notice>}
      {location.state?.emailLinkError && <Notice>{uiText("If you opened a confirmation link, try logging in. To use a new link, request another email and open it in this browser.")}</Notice>}
      {location.state?.googleError && <Notice error>{uiText(location.state.googleError)}</Notice>}
      <form onSubmit={submit} className="form-stack">
        {showModes ? <Field label={uiText("Email or Username")} visualLabel={false}>
            <span className="field-prefix">
              <Icon name="user" size={17}/>
              <input aria-label={uiText("Email or Username")} name="username" required
                autoComplete="username" autoCapitalize="none" spellCheck={false}
                placeholder={uiText(role === "student" ? "Parent email" : "Email or Username")}
                value={email} onChange={(e) => { setEmail(e.target.value); action.setError(""); setAuthError(""); }}/>
            </span>
          </Field> : <Field
          label={uiText("Email")}
          name="username"
          type={admin ? "email" : "text"}
          required
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          placeholder={admin ? undefined : uiText("Your email address")}
          value={email}
          onChange={(e) => { setEmail(e.target.value); action.setError(""); setAuthError(""); }}
        />}
        <Password
          name="password"
          required
          iconOnly
          visualLabel={!showModes}
          placeholder={showModes ? uiText("Password") : undefined}
          autoComplete="current-password"
          value={password}
          onChange={(e) => { setPassword(e.target.value); action.setError(""); setAuthError(""); }}
        />
        <Link
          className="align-right"
          to={`/forgot-password?role=${admin ? "administrator" : role === "student" ? "parent" : "educator"}`}
          state={{ email }}
        >{uiText("Forgot password?")}</Link>
        {(action.error || authError) && (
          <Notice error>{uiText(action.error || authError)}</Notice>
        )}
        {isSectionLogin(email) && <Notice>{uiText("This section login has been removed. Use an active educator email address.")}</Notice>}
        {sent && (
          <Notice>{uiText("Confirmation email requested. Check your inbox and spam folder.")}</Notice>
        )}
        <button disabled={action.busy || (admin && isSectionLogin(email))} aria-busy={action.busy}
          className="glass-button glass-button--primary lk:hover:scale-[1.02] lk:active:scale-[0.98]" type="submit">
          {action.busy ? uiText("Logging in…") : uiText(showModes ? "Sign In" : "Log in")}
          {action.busy ? <span className="glass-submit-spinner" aria-hidden="true"/> : <Icon name="arrow"/>}
        </button>
      </form>
      {!admin && repository.signInWithGoogle && <GoogleContinue repository={repository} action={action} role={educatorEntry ? "educator" : "learning-adult"} />}
    </AuthLayout>
  );
}
export function Register({ setup = false }) {
  useUiLanguage();
  const { repository, locked, child } = useApp(),
    action = useAction();
  const [sent, setSent] = useState(false);
  const [password, setPassword] = useState(""),
    [confirm, setConfirm] = useState("");
  const [registrationParams]=useSearchParams();
  const educatorLink = !setup && registrationParams.get("role") === "educator";
  const returnPath = setup ? "/admin-login" : locked ? "/adult-unlock" : authPath("login", "student", registrationParams);
  const showModes = !setup && !locked && !repository.collection && !sent;
  const [registeredEmail, setRegisteredEmail] = useState("");
  const [resent, setResent] = useState(false);
  const [resendIn, startResendCooldown] = useEmailCooldown();
  const requestedGrade = Number(registrationParams.get('grade'));

  async function submit(e) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    await action.run(async () => {
      const accountName = String(form.get("name") ?? "").trim();
      const registrationEmail = setup ? repository.config.ADMIN_SETUP_EMAIL : String(form.get("email") ?? "").trim();
      if (!accountName || accountName.length > 160) throw new Error("Enter your full name (up to 160 characters).");
      requireMailbox(registrationEmail);
      if (form.get("new-password") !== form.get("confirm-password")) throw new Error("The passwords do not match.");
      requireStrongPassword(form.get("new-password"));
      const enrollment = setup ? {grade_levels: []} : readEnrollment(form);
      const outcome = await repository.register({
        name: accountName,
        email: registrationEmail,
        password: form.get("new-password"),
        ...enrollment,
      });
      setRegisteredEmail(registrationEmail);
      setPassword("");
      setConfirm("");
      setResent(false);
      if (outcome?.confirmationRequested !== false) startResendCooldown();
      setSent(outcome?.confirmationRequested === false ? "pending" : "sent");
    });
  }
  if (educatorLink) return <Navigate to={locked && child ? "/adult-unlock" : authPath("login", "educator")} replace/>;
  return (
    <AuthLayout
      mode={showModes ? "register" : undefined}
      title={sent === "sent" ? uiText("Check your email") : sent ? uiText("Continue with your email") : setup ? uiText("Administrator setup") : uiText("Create your LinguaKids account")}
      subtitle={
        sent
          ? uiText(setup ? "Verify your email before you sign in." : "Verify your email to open your child’s missions.")
          : setup
          ? "Only a verified administrator invitation can activate this account."
          : uiText("Parents set up a home learning profile for their child.")
      }
    >
      {!setup && locked && child ? (
        <Notice>{uiText(child.family ? "Log out of the current learning session before registering another account." : "Exit the current student session with your adult account before registering on this device.")}{" "}
          <Link to={child.family ? "/student" : "/adult-unlock"}>{uiText(child.family ? "Back to learning" : "Return to educator controls")}</Link>
        </Notice>
      ) : setup && !repository.config.ADMIN_SETUP_EMAIL ? (
        <Notice>{uiText("Administrator setup is not configured.")}{" "}
          <Link to="/admin-login">{uiText("Open administrator login")}</Link>.
        </Notice>
      ) : !setup && repository.collection ? (
        <div className="form-stack">
          <Notice>{uiText("Create your account online so you can verify your email. For offline collection, use the educator account prepared on this laptop.")}</Notice>
          <a className="button" href={grades.includes(requestedGrade)?`${onlineParentRegistration}&grade=${requestedGrade}`:onlineParentRegistration}>
            {uiText("Open online registration")} <Icon name="arrow"/>
          </a>
          <Link to={returnPath}>{uiText("Go to offline login")}</Link>
        </div>
      ) : sent ? (
        <div className="form-stack">
          <Notice>
            <strong style={{overflowWrap:"anywhere"}}>{registeredEmail}</strong>{" "}
            {sent === "sent"
              ? uiText(setup ? "Registration successful! Check your inbox for the verification link before logging in." : "Registration successful! Open the verification link in your inbox to start learning.")
              : uiText("If this email already has an account, log in or reset your password. If verification is pending, request another confirmation email.")}
          </Notice>
          <small>{uiText("Open the LinguaKids confirmation link in the same browser you used to register. Check Spam if it is missing.")}</small>
          {resent && <Notice>{uiText("If verification is still pending, the latest confirmation link can be sent to this email.")}</Notice>}
          {action.error && <Notice error>{uiText(action.error)}</Notice>}
          <Button type="button" variant="secondary" disabled={action.busy || resendIn > 0} onClick={() => action.run(async () => {
            setResent(false);
            await repository.resend(registeredEmail);
            startResendCooldown();
            setResent(true);
          })}>{action.busy ? uiText("Requesting email…") : resendIn
            ? uiText("Resend in {0}s", [resendIn]) : uiText("Resend confirmation email")}</Button>
          <Link className="button" to={returnPath} state={setup ? undefined : { educatorLogin: registeredEmail }}>{uiText("Go to login")}</Link>
          {!setup && <button type="button" className="text-button" disabled={action.busy} onClick={()=>{
            action.setError("");
            setSent(false);
          }}>{uiText("Use another email")}</button>}
        </div>
      ) : (
        <form onSubmit={submit} className="form-stack">
          <Field label={uiText(setup ? "Full name" : "Parent or guardian’s name")} name="name" required maxLength={160} autoComplete="name" />
          <Field
            label={uiText(setup ? "Email" : "Parent or guardian’s email")}
            name="email"
            type="email"
            required
            maxLength={254}
            autoComplete="email"
            autoCapitalize="none"
            spellCheck={false}
            defaultValue={setup ? repository.config.ADMIN_SETUP_EMAIL : ""}
            readOnly={setup}
          />
          {!setup && <small>{uiText("We’ll send the verification link to the email address you enter here.")}</small>}
          {!setup && <EnrollmentFields busy={action.busy} defaultGrade={requestedGrade} />}
          <Password
            name="new-password"
            iconOnly
            required
            minLength={passwordMinimum}
            autoComplete="new-password"
            aria-describedby="registration-password-rules"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
          <Password
            label={uiText("Confirm password")}
            iconOnly
            name="confirm-password"
            required
            minLength={passwordMinimum}
            autoComplete="new-password"
            aria-describedby="registration-password-rules"
            aria-invalid={Boolean(confirm && password !== confirm)}
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
          />
          <PasswordRequirements id="registration-password-rules" password={password} confirmation={confirm}/>
          <label className="checkbox">
            <input type="checkbox" required />{uiText("I will use student profiles responsibly and guide learners using LinguaKids.")}</label>
          {action.error && <Notice error>{uiText(action.error)}</Notice>}
          <button type="submit" disabled={action.busy} aria-busy={action.busy}
            className="glass-button glass-button--primary lk:hover:scale-[1.02] lk:active:scale-[0.98]">
            {action.busy
              ? uiText("Creating account…")
              : uiText(setup ? "Create account & verify email" : "Create Account")}
            {action.busy ? <span className="glass-submit-spinner" aria-hidden="true"/> : <Icon name="arrow"/>}
          </button>
        </form>
      )}
      {!sent && !setup && !repository.collection && !(locked && child) && !showModes &&
        <Link className="auth-account-link" to={returnPath}>{uiText("Already registered? Log in")}</Link>}
    </AuthLayout>
  );
}
export function ForgotPassword() {
  useUiLanguage();
  const { repository, authError } = useApp(),
    [params] = useSearchParams(),
    location = useLocation(),
    action = useAction();
  const [email, setEmail] = useState(location.state?.email || ""),
    [sentEmail, setSentEmail] = useState("");
  const sent = Boolean(sentEmail);
  const [cooldown, startCooldown] = useEmailCooldown();
  async function submit(e) {
    e.preventDefault();
    await action.run(async () => {
      const address = email.trim();
      requireMailbox(address);
      await repository.resetEmail(address);
      setSentEmail(address);
      startCooldown();
    });
  }
  return (
    <AuthLayout
      title={sent ? uiText("Check your email") : uiText("Reset your password")}
      subtitle="Enter the email you used for LinguaKids."
    >
      {(params.has("expired") || authError) && (
        <Notice error>{uiText("This recovery link has expired or cannot be opened here. Request a new link below.")}</Notice>
      )}
      <form onSubmit={submit} className="form-stack">
        <Field
          label={uiText("Account email")}
          type="email"
          required
          autoComplete="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
        {sent && (
          <>
            <Notice>{uiText("If this account exists, a reset link has been sent. Open the latest email and select Reset password. Check spam too.")}</Notice>
            {/@(?:gmail|googlemail)\.com$/i.test(sentEmail) && (
              <a className="button" href="https://mail.google.com/" target="_blank" rel="noreferrer">
                {uiText("Open Gmail")}
              </a>
            )}
          </>
        )}
        {action.error && <Notice error>{uiText(action.error)}</Notice>}
        <Button disabled={action.busy || cooldown > 0} type="submit">
          {cooldown
            ? uiText("Resend in {0}s", [cooldown])
            : sent
              ? uiText("Resend reset link")
              : uiText("Send reset link")}
        </Button>
        <Link
          to={
            params.get("role") === "administrator" ? "/admin-login" : authPath("login", entryRole(params))
          }
        >{uiText("Back to login")}</Link>
      </form>
    </AuthLayout>
  );
}
export function ResetPassword() {
  useUiLanguage();
  const { repository, recovery, recoveryEmail, user, session, locked, child, setAuthError } = useApp(),
    navigate = useNavigate(),
    action = useAction();
  const [password, setPassword] = useState(""),
    [confirm, setConfirm] = useState("");
  return (
    <AuthLayout
      title={recovery ? uiText("Choose your new password") : uiText("Open your recovery email")}
      subtitle="Use the latest secure link sent to your email."
    >
      {!recovery ? (
        <Link className="button" to="/forgot-password">{uiText("Request a new reset link")}</Link>
      ) : (
        <form
          className="form-stack"
          onSubmit={(e) => {
            e.preventDefault();
            action.run(async () => {
              if (password !== confirm)
                throw new Error("The passwords do not match.");
              requireStrongPassword(password);
              const currentAccount = user ?? await repository.profile(session).catch(() => null);
              const account = await repository.updatePassword(password) ?? currentAccount;
              const target = account?.role === "administrator" ? "/admin-login"
                : locked && !child?.family ? "/adult-unlock" : "/login";
              const email = account?.email || recoveryEmail || session?.user?.email;
              setAuthError("");
              navigate(target, {replace: true, state: {passwordReset: true, educatorLogin: email, resetRole: account?.role}});
            });
          }}
        >
          {recoveryEmail && <Notice>{uiText("Resetting the password for {0}.", [recoveryEmail])}</Notice>}
          <Password
            label={uiText("New password")}
            name="new-password"
            required
            minLength={passwordMinimum}
            autoComplete="new-password"
            aria-describedby="reset-password-rules"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
          <Password
            label={uiText("Confirm password")}
            name="confirm-password"
            required
            minLength={passwordMinimum}
            autoComplete="new-password"
            aria-describedby="reset-password-rules"
            aria-invalid={Boolean(confirm && password !== confirm)}
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
          />
          <PasswordRequirements id="reset-password-rules" password={password} confirmation={confirm}/>
          {action.error && <Notice error>{uiText(action.error)}</Notice>}
          <Button disabled={action.busy} type="submit">
            {action.busy ? uiText("Saving…") : uiText("Save new password")}
          </Button>
        </form>
      )}
    </AuthLayout>
  );
}
export function AdultUnlock() {
  useUiLanguage();
  const { unlock, user, repository, childSession, lock } = useApp(),
    navigate = useNavigate(),
    location = useLocation(),
    action = useAction();
  if (repository.preview)
    return (
      <AuthLayout title={uiText("Return to the preview workspace")}>
        <p>{uiText("This demonstration has no account password.")}</p>
        <Button
          onClick={() => {
            childSession(null);
            lock(false);
            navigate(homeFor(user));
          }}
        >{uiText("Return to workspace")}</Button>
      </AuthLayout>
    );
  return (
    <AuthLayout
      title={uiText("Return to adult controls")}
      subtitle="Verify your account to leave student mode."
    >
      {location.state?.passwordReset && <Notice>{uiText("Your password has been changed. Log in with your new password.")}</Notice>}
      <form
        className="form-stack"
        onSubmit={(e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          action.run(async () => {
            const profile = await unlock(f.get("email"), f.get("password"));
            navigate(homeFor(profile), { replace: true });
          });
        }}
      >
        <Field
          label={uiText("Account email")}
          type="text"
          name="email"
          required
          defaultValue={location.state?.educatorLogin || user?.email || ""}
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
        />
        <Password name="password" required autoComplete="current-password" />
        {action.error && <Notice error>{uiText(action.error)}</Notice>}
        <Button disabled={action.busy} type="submit">{uiText("Verify account and exit")}</Button>
      </form>
      <Link to="/forgot-password">{uiText("Forgot password?")}</Link>
      <div className="educator-signup">
      </div>
    </AuthLayout>
  );
}
