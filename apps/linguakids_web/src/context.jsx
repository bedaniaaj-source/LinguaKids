import { useUiLanguage, setUiLanguage } from "./i18n";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import { scopeWorkspace } from './grade-scope';
import { errorText } from "./domain";
import { educatorLoginEmail } from "./section-logins";
import { configureSpeech, stopSpeech } from './speech';
import { normalizePreferences } from "./preferences";

const Context = createContext(null);
const studentSessionKey = "linguakids.react.child";
function savedStudentSession() {
  try {
    return JSON.parse(sessionStorage.getItem(studentSessionKey));
  } catch {
    return null;
  }
}
export function useApp() {
  return useContext(Context);
}
export function AppProvider({ repository, children }) {
  useUiLanguage();
  const [session, setSession] = useState(null),
    [user, setUser] = useState(null),
    [ready, setReady] = useState(false);
  const [recovery, setRecovery] = useState(false),
    [recoveryEmail, setRecoveryEmail] = useState(null),
    [authError, setAuthError] = useState("");
  const [emailCallback, setEmailCallback] = useState(null);
  const [studentHandoff, setStudentHandoff] = useState(false);
  const [child, setChildState] = useState(savedStudentSession);
  const [locked, setLockedState] = useState(
    () =>
      Boolean(child?.family) ||
      localStorage.getItem("linguakids.adult_locked") === "true" ||
      localStorage.getItem("flutter.linguakids.adult_locked") === "true",
  );
  const [data, setData] = useState(null),
    [loading, setLoading] = useState(false),
    [dataError, setDataError] = useState("");
  const version = useRef(0),
    mounted = useRef(true);
  const snapshotVersion = useRef(0),
    subject = useRef(null);
  const unlocking=useRef(false);
  const currentChild = useRef(child);
  const familyRenewal = useRef(null);
  useEffect(() => {
    configureSpeech((text, language, signal, natural) => {
      if (locked && !child?.token) throw new Error("Ask an adult to reopen your learning profile.");
      return repository.speechAudio(text, language, locked ? child.token : null, signal, natural);
    }, locked ? child?.token : session?.user.id);
    return () => { configureSpeech(null); stopSpeech(); };
  }, [repository, locked, child, session?.user.id]);
  useEffect(() => {
    mounted.current = true;
    function receive(state) {
      if (!mounted.current) return;
      const id = state.session?.user.id || null;
      if (subject.current !== id) {
        subject.current = id;
        version.current++;
        snapshotVersion.current++;
        setUser(null);
        setData(null);
        setDataError("");
      }
      setSession(state.session);
      setRecovery(state.recovery);
      setRecoveryEmail(state.recoveryEmail ?? null);
      if (state.emailCallback) setEmailCallback(state.emailCallback);
      if (state.error) setAuthError(errorText(state.error));
    }
    const unsubscribe = repository.subscribe(receive);
    repository
      .initialize()
      .then(receive)
      .catch((e) => setAuthError(errorText(e)))
      .finally(() => {
        if (mounted.current) setReady(true);
      });
    return () => {
      mounted.current = false;
      unsubscribe();
    };
  }, [repository]);
  useEffect(() => {
    const current = ++version.current;
    if (!session) {
      setUser(null);
      return;
    }
    repository
      .profile(session)
      .then((profile) => {
        if (version.current === current) setUser(profile);
      })
      .catch((e) => {
        if (version.current === current) {
          setUser(null);
          setAuthError(errorText(e));
        }
      });
  }, [session, repository]);
  const refresh = useCallback(async () => {
    if (!user || user.role === "parent" || user.status !== "active" || locked || recovery) return;
    const current = ++snapshotVersion.current;
    setLoading(true);
    setDataError("");
    try {
      const snapshot = await repository.snapshot();
      if (mounted.current && snapshotVersion.current === current)
        setData(scopeWorkspace(snapshot,user));
    } catch (e) {
      if (mounted.current && snapshotVersion.current === current)
        setDataError(errorText(e));
    } finally {
      if (mounted.current && snapshotVersion.current === current)
        setLoading(false);
    }
  }, [repository, user, locked, recovery]);
  useEffect(() => {
    if (locked || user?.role === "parent" || user?.status !== "active") return;
    const retry = () => refresh();
    window.addEventListener("online", retry);
    window.addEventListener("focus", retry);
    return () => {
      window.removeEventListener("online", retry);
      window.removeEventListener("focus", retry);
    };
  }, [refresh, locked, user?.status]);
  useEffect(() => {
    let active = true;
    if (locked && child?.family) return;
    if (!user) {
      document.documentElement.style.fontSize = "16px";
      document.documentElement.dataset.muted = "false";
      document.documentElement.dataset.reducedMotion = "false";
      setUiLanguage("en");
      return;
    }
    if (user.role === "parent") return;
    repository
      .preferences(user.id)
      .then((saved) => {
        if (!active) return;
        const prefs = normalizePreferences(saved);
        document.documentElement.style.fontSize = `${prefs.text_scale * 16}px`;
        document.documentElement.dataset.reducedMotion = String(
          !!prefs.reduced_motion,
        );
        document.documentElement.dataset.muted = String(!!prefs.muted);
        setUiLanguage(prefs.locale);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [repository, user?.id, locked, child?.family]);
  useEffect(() => {
    snapshotVersion.current++;
    setData(null);
    if (user && !locked) refresh();
  }, [user?.id, user?.status, locked]);
  const lock = useCallback((value, persist = true) => {
    snapshotVersion.current++;
    if (persist) {
      localStorage.setItem("linguakids.adult_locked", String(value));
      localStorage.setItem("flutter.linguakids.adult_locked", String(value));
    }
    setLockedState(value);
  }, []);
  const childSession = useCallback(value => {
    if (value)
      sessionStorage.setItem(studentSessionKey, JSON.stringify(value));
    else sessionStorage.removeItem(studentSessionKey);
    currentChild.current = value;
    setChildState(value);
  }, []);
  const requestFamilySession = useCallback(async ownerId => {
    const opened = await repository.rpc("open_parent_learning_session");
    return {
      ...opened,
      owner_id: ownerId,
      family: true,
      accountRetained: true,
    };
  }, [repository]);
  const renewFamilyLearning = useCallback(async token => {
    const current = currentChild.current;
    if (!current?.family || current.token !== token || user?.role !== "parent" ||
        user.status !== "active" || user.id !== current.owner_id || session?.user.id !== user.id) return false;
    if (familyRenewal.current?.token === token) return familyRenewal.current.promise;
    const promise = (async () => {
      const renewed = await requestFamilySession(user.id);
      if (currentChild.current?.token !== token) {
        void repository.studentRpc("close_child_session", {}, renewed.token).catch(() => {});
        return false;
      }
      childSession(renewed);
      return renewed.token;
    })();
    familyRenewal.current = { token, promise };
    try {
      return await promise;
    } finally {
      if (familyRenewal.current?.promise === promise) familyRenewal.current = null;
    }
  }, [user, session?.user.id, repository, requestFamilySession, childSession]);
  useEffect(() => {
    if (!ready || !child?.accountRetained || session?.user.id === child.owner_id) return;
    childSession(null);
    lock(false, false);
  }, [ready, child, session?.user.id, childSession, lock]);
  // Upgrade an older classroom handoff before rendering the student workspace.
  const clearingLegacyAdult = Boolean(!recovery && !unlocking.current && locked && child?.token && !child.family &&
    session && repository.suspendAdultForStudent);
  useEffect(()=>{
    if(!ready || !clearingLegacyAdult)return;
    let active=true;
    repository.suspendAdultForStudent().then(()=>{
      if(active){setSession(null);setUser(null);}
    }).catch(error=>{
      if(active){childSession(null);setAuthError(errorText(error));}
    });
    return()=>{active=false;};
  },[ready,clearingLegacyAdult,repository,child?.token,session?.user.id]);
  async function openStudent(id, activityId) {
    const family = user.role === "parent";
    const opened = family
      ? await requestFamilySession(user.id)
      : await repository.rpc("open_child_session", {p_child_id: id});
    opened.owner_id = user.id;
    if (activityId) opened.initial_activity_id = activityId;
    const signOutAdult = !family && Boolean(repository.suspendAdultForStudent);
    if (signOutAdult) setStudentHandoff(true);
    try {
      if (signOutAdult) await repository.suspendAdultForStudent();
      childSession(opened);
      lock(true, !family);
      return opened;
    } catch(error) {
      try{await repository.studentRpc('close_child_session',{},opened.token);}catch{}
      throw error;
    } finally {
      if (signOutAdult) setStudentHandoff(false);
    }
  }
  async function endFamilyLearning() {
    if (!child?.family) return;
    if (child.accountRetained && session?.user.id === child.owner_id) await repository.signOut();
    const token = currentChild.current?.token ?? child.token;
    childSession(null);
    lock(false);
    setAuthError("");
    stopSpeech();
    void repository.studentRpc("close_child_session", {}, token).catch(() => {});
  }
  async function unlock(email, password, requiredRole) {
    unlocking.current=true;
    try {
    const profile = requiredRole
      ? await repository.signIn(email, password, requiredRole)
      : await repository.signIn(educatorLoginEmail(email), password);
    try {
    if (
      child?.owner_id &&
      child.owner_id !== profile.id &&
      profile.role !== "administrator"
    )
      throw new Error(child?.family ? "Use the parent account that opened this profile." : "Use the educator account that opened this profile.");
    if (child) {
      try {
        await repository.studentRpc("close_child_session", {}, child.token);
      } catch (error) {
        // Invalid, expired and revoked tokens are already unusable. Adult
        // verification and the owner check above still have to succeed.
        if (error.code !== "42501") throw error;
      }
    }
    childSession(null);
    lock(false);
    setUser(profile);
    return profile;
    } catch(error) {
      // A successful password check may already have installed an adult JWT.
      // Do not leave that session behind if ownership or session closure fails.
      if(repository.suspendAdultForStudent){
        try{await repository.suspendAdultForStudent();}
        catch(signOutError){childSession(null);setAuthError(errorText(signOutError));}
      }
      throw error;
    }
    } finally {unlocking.current=false;}
  }
  return (
    <Context.Provider
      value={{
        repository,
        session,
        user,
        setUser,
        ready:ready&&!clearingLegacyAdult,
        recovery,
        recoveryEmail,
        emailCallback,
        setEmailCallback,
        authError,
        setAuthError,
        studentHandoff,
        locked,
        lock,
        child,
        childSession,
        openStudent,
        renewFamilyLearning,
        endFamilyLearning,
        unlock,
        data,
        loading,
        dataError,
        refresh,
      }}
    >
      {children}
    </Context.Provider>
  );
}
