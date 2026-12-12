import { AccountModeBanner } from './grade-admissions';
import { setPublicEnglish, uiText, useUiLanguage } from "./i18n";
import { lazy, Suspense, useEffect, useLayoutEffect, useState } from "react";
import {
  HashRouter,
  Link,
  Navigate,
  Route,
  Routes,
  useLocation,
  useNavigate,
} from "react-router-dom";
import { AppProvider, useApp } from "./context";
import {
  AdultUnlock,
  ForgotPassword,
  Login,
  Register,
  ResetPassword,
} from "./auth";
import { WarmEditorialLandingPage } from "./WarmEditorialLandingPage";
import { PublicLegalPage } from "./PublicLegalPage";
import { authPath } from "./account-entry";
import { homeFor } from "./domain";
import { CollectionBanner, CollectionCapture, CollectionPage } from "./collection";
import { FamilyHome } from "./family-home";
import { InstallApp, isInstalledLaunch } from "./install-app";
import { Brand, Button, Loading, Notice, Select, useAction } from "./ui";

const WorkspaceShell = lazy(() => import("./workspace").then(module => ({default: module.WorkspaceShell})));
const WorkspacePage = lazy(() => import("./workspace").then(module => ({default: module.WorkspacePage})));
const Presentation = lazy(() => import("./workspace").then(module => ({default: module.Presentation})));
const StudentPage = lazy(() => import("./reader").then(module => ({default: module.StudentPage})));
const MaterialReader = lazy(() => import("./reader").then(module => ({default: module.MaterialReader})));
const TeacherStudentPreview = lazy(() => import("./adventure/TeacherStudentAccess").then(module => ({default: module.TeacherStudentPreview})));

function PreviewAccess() {
  useUiLanguage();
  const { repository, user, locked, lock, childSession } = useApp(),
    navigate = useNavigate();
  const {pathname} = useLocation();
  const action = useAction();
  const [requestedRole,setRequestedRole] = useState(null);
  const [homeGrade,setHomeGrade] = useState(1);
  useEffect(()=>{
    if(!requestedRole || user?.role!==requestedRole) return;
    navigate(requestedRole==="parent" ? "/family" : requestedRole==="administrator" ? "/workspace/overview" : "/workspace/home");
  },[requestedRole,user?.role,navigate]);
  function openPreview(role, grade) {
    return action.run(async () => {
      if (locked) {
        childSession(null);
        lock(false);
      }
      await repository.enterPreview(role, grade);
      setRequestedRole(role);
    });
  }
  return (
    <div className="preview-access panel">
      <h1><Brand /></h1>
      <p>{uiText("Choose your workspace for local testing.")}</p>
      <div className="actions">
        {["educator", "administrator"].map((role) => (
          <Button
            key={role}
            disabled={action.busy || Boolean(requestedRole)}
            onClick={() => openPreview(role)}
          >{uiText(role === 'educator' ? 'Educator' : 'Administrator')}
          </Button>
        ))}
        <InstallApp autoShow={!locked && pathname === '/login'}/>
      </div>
      <div className="actions">
        <Select label="Home learning grade" value={homeGrade}
          onChange={event => setHomeGrade(Number(event.target.value))}
          values={[1,2,3,4,5,6].map(grade => [grade, uiText("Grade {0}", [grade])])} />
        <Button variant="secondary" icon="home" disabled={action.busy || Boolean(requestedRole)}
          onClick={() => openPreview("parent", homeGrade)}>{uiText("Learn at home")}</Button>
      </div>
      {action.error && <Notice error>{action.error}</Notice>}
    </div>
  );
}
function PublicAccount({ children, registration = false, administratorLogin = false }) {
  useUiLanguage();
  const { locked, child, repository, recovery } = useApp();
  const { state } = useLocation();
  const administratorReturn = administratorLogin && state?.passwordReset && state.resetRole === "administrator";
  if (repository.preview) return <PreviewAccess />;
  if (locked && !recovery && !registration && !administratorReturn)
    return <Navigate to={child ? "/student" : "/adult-unlock"} replace />;
  return children;
}
function AppRoutes() {
  useUiLanguage();
  const { ready, recovery, emailCallback, setEmailCallback, repository, studentHandoff, locked, child, session, user, authError } = useApp(),
    location = useLocation(),
    navigate = useNavigate();
  useLayoutEffect(() => {
    setPublicEnglish(["/", "/register", "/admin-setup"].includes(location.pathname.replace(/\/+$/, "") || "/"));
    return () => setPublicEnglish(false);
  }, [location.pathname]);
  useEffect(() => {
    if (!ready || !emailCallback || recovery) return;
    setEmailCallback(null);
    if (locked && emailCallback.type !== "recovery-error") return;
    const adminSetupEmail = repository.config?.ADMIN_SETUP_EMAIL;
    const admin = adminSetupEmail && adminSetupEmail.toLowerCase() === emailCallback.email?.toLowerCase();
    const authDestination = {
      google: homeFor({role:emailCallback.role}),
      "google-error": authPath("login", emailCallback.role === "educator" ? "educator" : "student"),
      "parent-confirmed": "/family",
      "recovery-error": "/forgot-password?expired=1",
    };
    navigate(authDestination[emailCallback.type] ?? (admin ? "/admin-login" : "/login"), {
      replace: true,
      state: {
        educatorLogin: emailCallback.email,
        emailConfirmed: emailCallback.type === "confirmed",
        emailLinkError: emailCallback.type === "link-error",
        googleError: emailCallback.type === "google-error" ? emailCallback.message : null,
      },
    });
  }, [ready, emailCallback, recovery, locked, repository, setEmailCallback, navigate]);
  useEffect(() => {
    function key(e) {
      if (e.ctrlKey && e.shiftKey && e.code === "Digit9") {
        e.preventDefault();
        navigate(locked ? "/adult-unlock" : "/admin-login");
      }
    }
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [navigate, locked]);
  useEffect(() => {
    const intro = document.getElementById("app-launch-intro");
    if (!ready || !intro || intro.hidden) return;
    intro.classList.add("is-ready");
    const timer = setTimeout(() => intro.remove(), 260);
    return () => clearTimeout(timer);
  }, [ready]);
  if (!ready) return <Loading text="Opening LinguaKids…" />;
  if (recovery && location.pathname !== "/reset-password")
    return <Navigate to="/reset-password" replace />;
  if (emailCallback && !recovery && (!locked || emailCallback.type === "recovery-error"))
    return <Loading text="Opening your email link…" />;
  // The auth subscriber can clear the adult session before the pupil lock is ready.
  if (studentHandoff && !session && !locked)
    return <Loading text="Opening your learning profile…" />;
  if (location.pathname === "/student" && session && !user && !authError)
    return <Loading text="Opening your learning profile…" />;
  if (location.pathname === "/" && !repository.preview && isInstalledLaunch()) {
    if (locked) return <Navigate to={child ? "/student" : "/adult-unlock"} replace />;
    if (session && !user && !authError) return <Loading text="Opening LinguaKids…" />;
    if (user?.status === "active") return <Navigate to={homeFor(user)} replace />;
    return <Navigate to="/login" replace />;
  }
  return (
    <>
      {repository.preview && (
        <div className="preview-banner">{uiText("Local testing ·")}{" "}
          <Link to="/login">{uiText("Switch workspace")}</Link>
        </div>
      )}
      <AccountModeBanner/><CollectionBanner/><CollectionCapture/>
      <Suspense fallback={<Loading text="Opening LinguaKids…"/>}>
      <Routes>
        <Route path="/google-setup" element={<Navigate to="/login" replace />}/>
        <Route path="/collection" element={<CollectionPage/>}/>
        <Route path="/" element={repository.preview ? <Navigate to={locked ? "/student" : "/login"} replace />
          : <WarmEditorialLandingPage
              onSignIn={role => navigate(authPath("login", role, new URLSearchParams({reauth: "1"})))}
              onGetStarted={() => navigate(authPath("register", "student"))}
              onStartJourney={() => navigate(authPath("login", "student", new URLSearchParams({reauth: "1"})))}/>} />
        <Route
          path="/login"
          element={
            <PublicAccount>
              <Login />
            </PublicAccount>
          }
        />
        <Route
          path="/admin-login"
          element={
            <PublicAccount administratorLogin>
              <Login admin />
            </PublicAccount>
          }
        />
        <Route
          path="/register"
          element={
            <PublicAccount registration>
              <Register />
            </PublicAccount>
          }
        />
        <Route
          path="/admin-setup"
          element={
            <PublicAccount>
              <Register setup />
            </PublicAccount>
          }
        />
        <Route path="/forgot-password" element={<ForgotPassword />} />
        <Route path="/privacy" element={<PublicLegalPage policy="privacy"/>} />
        <Route path="/terms" element={<PublicLegalPage policy="terms"/>} />
        <Route path="/reset-password" element={<ResetPassword />} />
        <Route path="/adult-unlock" element={locked && child?.family ? <Navigate to="/student" replace /> : <AdultUnlock />} />
        <Route path="/student" element={!locked && user?.role === "parent" && user.status === "active"
          ? <FamilyHome /> : <StudentPage />} />
        <Route path="/student-preview" element={<TeacherStudentPreview Reader={MaterialReader}/>} />
        <Route path="/family" element={<FamilyHome />} />
        <Route path="/presentation" element={<Presentation />} />
        <Route path="/workspace/reading" element={<Navigate to="/workspace/stories" replace />} />
        <Route path="/workspace/:section" element={<WorkspaceShell />}>
          <Route index element={<WorkspacePage />} />
        </Route>
        <Route
          path="*"
          element={
            <div className="panel">
              <Notice>{"This page is not available."}</Notice>
              <Link to="/">{"Return to LinguaKids"}</Link>
            </div>
          }
        />
      </Routes>
      </Suspense>
    </>
  );
}
export default function App({ repository }) {
  useUiLanguage();
  return (
    <AppProvider repository={repository}>
      <HashRouter>
        <AppRoutes />
      </HashRouter>
    </AppProvider>
  );
}
