import {useEffect, useRef} from "react";
import {Navigate, useNavigate} from "react-router-dom";
import {AuthLayout} from "./auth";
import {useApp} from "./context";
import {homeFor} from "./domain";
import {uiText} from "./i18n";
import {Button, Loading, Notice, useAction} from "./ui";

export function FamilyHome() {
  const {repository, session, user, setUser, locked, child, openStudent, authError} = useApp();
  const navigate = useNavigate();
  const action = useAction();
  const attempted = useRef(null);
  const isParent = user?.role === "parent" && user.status === "active";
  useEffect(() => {
    if (locked || !isParent || attempted.current === user.id) return;
    attempted.current = user.id;
    void action.run(() => openStudent());
  }, [locked, isParent, user?.id, action.run, openStudent]);

  if (locked) return <Navigate to={child ? "/student" : "/adult-unlock"} replace />;
  if (action.busy && !action.error) return <Loading text="Preparing your learning missions…" />;
  if (!user && !session) return <Navigate to="/login?mode=family" replace />;
  if (user && !isParent) return <Navigate to={user.status === "active" ? homeFor(user) : "/login"} replace />;
  if (!authError && !action.error) return <Loading text="Preparing your learning missions…" />;

  return <AuthLayout title={uiText("Couldn’t open your learning missions")}>
    <div className="form-stack">
      <Notice error>{uiText(action.error || authError)}</Notice>
      {isParent && <Button disabled={action.busy} onClick={() => action.run(() => openStudent())}>
        {uiText("Try again")}
      </Button>}
      <Button variant="ghost" disabled={action.busy} onClick={() => action.run(async () => {
        await repository.signOut();
        setUser(null);
        navigate("/login", {replace:true});
      })}>{uiText("Log out")}</Button>
    </div>
  </AuthLayout>;
}
