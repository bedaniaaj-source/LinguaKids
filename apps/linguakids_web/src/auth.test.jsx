import { beforeEach, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import App from "./App";
const user = {
  id: "fixture-user",
  name: "Fixture Administrator",
  email: "fixture@school.edu.ph",
  role: "administrator",
  status: "active",
};
function repository(state = { session: null, recovery: false }) {
  let current = { ...state };
  let activeProfile = user;
  let listener;
  return {
    config: {},
    subscribe: (fn) => {
      listener = fn;
      return () => {};
    },
    initialize: async () => current,
    profile: async () => (current.session ? activeProfile : null),
    rpc: vi.fn(async () => null),
    publishLogin(profile) {
      activeProfile = profile;
      current = { session: { user: { id: profile.id, email_confirmed_at: "2026-11-27T12:00:00Z" } }, recovery: false };
      listener(current);
    },
    preferences: async () => ({
      locale: "en",
      text_scale: 1,
      muted: false,
      reduced_motion: false,
    }),
    snapshot: async () => ({
      materials: [],
      records: [],
      children: [],
      attempts: [],
      educators: [],
      models: [],
    }),
    resetEmail: vi.fn(async () => {}),
    resend: vi.fn(),
    register: vi.fn(),
    updatePassword: vi.fn(async () => {
      current = { session: null, recovery: false };
      listener(current);
    }),
    signIn: vi
      .fn()
      .mockRejectedValueOnce(new Error("Incorrect email or password."))
      .mockResolvedValueOnce(user),
    signOut: vi.fn(async () => {
      current = { session: null, recovery: false };
      listener(current);
    }),
  };
}
beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  window.history.replaceState(null, "", "/#/");
});
it('keeps an active email after a password error without offering removed sections',async()=>{
  window.location.hash='#/login';const repo=repository();render(<App repository={repo}/>);
  const input=await screen.findByRole('textbox',{name:'Email or Username'});
  expect(screen.queryByRole('combobox',{name:'Choose your grade and section'})).toBeNull();
  fireEvent.change(input,{target:{value:'teacher@school.edu.ph'}});
  fireEvent.change(screen.getByLabelText('Password',{exact:true}),{target:{value:'fixture-password'}});
  fireEvent.click(screen.getByRole('button',{name:'Sign In'}));
  await screen.findByText('Incorrect email or password.');
  expect(repo.signIn).toHaveBeenCalledExactlyOnceWith('teacher@school.edu.ph','fixture-password','learning-adult');
  expect(input.value).toBe('teacher@school.edu.ph');
});
it('explains that a former section login has been removed',async()=>{
  window.location.hash='#/admin-login';const repo=repository();render(<App repository={repo}/>);
  fireEvent.change(await screen.findByRole('textbox',{name:'Email'}),{target:{value:'mapagmahal@gmail.com'}});
  await screen.findByText(/This section login has been removed/);
  expect(screen.getByRole('button',{name:'Log in'}).disabled).toBe(true);
  expect(repo.signIn).not.toHaveBeenCalled();
});
it("blocks an incomplete educator login and registers a teacher with their own email", async () => {
  window.location.hash = "#/login";
  const repo = repository();
  render(<App repository={repo} />);
  fireEvent.change(await screen.findByRole("textbox", { name: "Email or Username" }), {
    target: { value: "mapagmal" },
  });
  fireEvent.change(screen.getByLabelText("Password", { exact: true }), {
    target: { value: "fixture-password" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Sign In" }));
  await screen.findByText("Enter your complete email address.");
  expect(repo.signIn).not.toHaveBeenCalled();

  fireEvent.click(screen.getAllByRole("link", { name: "Register" })[0]);
  await screen.findByRole("heading", { name: "Create your LinguaKids account" });
  await chooseRole("educator");
  fireEvent.change(screen.getByLabelText("Full name"), { target: { value: " Demo Teacher " } });
  fireEvent.change(screen.getByLabelText("Email", { exact: true }), { target: { value: "teacher@school.edu.ph" } });
  expect(screen.queryByLabelText("Teacher invitation code")).toBeNull();
  fireEvent.change(screen.getByRole("combobox", { name: "Grade you teach" }), { target: { value: "4" } });
  fireEvent.change(screen.getByLabelText("Password", { exact: true }), { target: { value: "Fixture-password!2" } });
  fireEvent.change(screen.getByLabelText("Confirm password"), { target: { value: "Fixture-password!2" } });
  fireEvent.click(screen.getByRole("checkbox", { name: /use student profiles responsibly/ }));
  fireEvent.click(screen.getByRole("button", { name: "Create Account" }));
  await screen.findByRole("heading", { name: "Check your email" });
  expect(screen.getByText(/Registration successful! Check your inbox/)).toBeTruthy();
  expect(screen.getByText("teacher@school.edu.ph")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Resend confirmation email" }));
  await waitFor(() => expect(repo.resend).toHaveBeenCalledExactlyOnceWith("teacher@school.edu.ph"));
  fireEvent.click(screen.getByRole("link", { name: "Go to login" }));
  expect(repo.register).toHaveBeenCalledExactlyOnceWith({
    name: "Demo Teacher", email: "teacher@school.edu.ph", password: "Fixture-password!2",
    signup_role: "educator", grade_levels: [4],
  });
  expect((await screen.findByRole("textbox", { name: "Email or Username" })).value).toBe("teacher@school.edu.ph");
});
it("directs offline parents to online registration with their selected grade", async () => {
  window.location.hash = "#/register?grade=4";
  const repo = {...repository(), collection: true, subscribeCollection: () => () => {}};
  render(<App repository={repo} />);

  const signupLink = await screen.findByRole("link", { name: "Open online registration" });
  expect(signupLink.getAttribute("href")).toBe("https://linguakids-production-588cfc6c.up.railway.app/#/register?role=parent&grade=4");
  expect(screen.queryByRole("button", { name: "Create account & verify email" })).toBeNull();
  expect(repo.register).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("link", { name: "Go to offline login" }));
  expect(await screen.findByRole("button", { name: "Log in" })).toBeTruthy();
});

it("preserves admin login fields after a failure and retries into the admin workspace", async () => {
  window.location.hash = "#/admin-login";
  const repo = repository();
  render(<App repository={repo} />);
  fireEvent.change(await screen.findByRole("textbox", { name: "Email" }), {
    target: { value: "fixture@school.edu.ph" },
  });
  fireEvent.change(screen.getByLabelText("Password", { exact: true }), {
    target: { value: "fixture-password" },
  });
  fireEvent.submit(
    screen.getByRole("button", { name: "Log in" }).closest("form"),
  );
  await screen.findByText("Incorrect email or password.");
  expect(screen.getByRole("textbox", { name: "Email" }).value).toBe(
    "fixture@school.edu.ph",
  );
  expect(screen.getByLabelText("Password", { exact: true }).value).toBe(
    "fixture-password",
  );
  fireEvent.submit(
    screen.getByRole("button", { name: "Log in" }).closest("form"),
  );
  await screen.findByRole("heading", { name: "Overview", level: 1 });
  expect(repo.signIn.mock.calls[1]).toEqual([
    "fixture@school.edu.ph",
    "fixture-password",
    "administrator",
  ]);
});
it("opens a dedicated reset form without sending email until explicit submission and then enforces cooldown", async () => {
  window.location.hash = "#/admin-login";
  const repo = repository();
  render(<App repository={repo} />);
  fireEvent.change(await screen.findByRole("textbox", { name: "Email" }), {
    target: { value: "fixture@school.edu.ph" },
  });
  fireEvent.click(screen.getByRole("link", { name: "Forgot password?" }));
  await screen.findByRole("heading", { name: "Reset your password" });
  expect(repo.resetEmail).not.toHaveBeenCalled();
  expect(screen.getByRole("textbox", { name: "Account email" }).value).toBe(
    "fixture@school.edu.ph",
  );
  fireEvent.submit(
    screen.getByRole("button", { name: "Send reset link" }).closest("form"),
  );
  await screen.findByRole("heading", { name: "Check your email" });
  expect(repo.resetEmail).toHaveBeenCalledWith("fixture@school.edu.ph");
  expect(screen.getByRole("button", { name: /Resend in/ }).disabled).toBe(true);
});
it("does not expose a new-password input without a verified recovery session", async () => {
  window.location.hash = "#/reset-password";
  render(<App repository={repository()} />);
  await screen.findByRole("heading", { name: "Open your recovery email" });
  expect(screen.queryByLabelText("New password")).toBe(null);
});
it("requires a separate password login after a verified signup link", async () => {
  const educator = {...user, name: "Fixture Grade Six Teacher", role:"educator", grade_levels:[6], registered_grade:6};
  const repo = repository({
    session: null,
    recovery: false,
    emailCallback: { type: "confirmed", email: educator.email },
  });
  repo.signIn.mockReset().mockImplementation(async () => {
    repo.publishLogin(educator);
    return educator;
  });
  render(<App repository={repo} />);
  await screen.findByText("Your email is verified. Log in with the password you chose.");
  expect(window.location.hash).toBe("#/login");
  expect(screen.getByRole("textbox", { name: "Email or Username" }).value).toBe(educator.email);
  expect(repo.signIn).not.toHaveBeenCalled();
  fireEvent.change(screen.getByLabelText("Password", { exact: true }), { target: { value: "Fixture-password!2" } });
  fireEvent.click(screen.getByRole("button", { name: "Sign In" }));
  expect((await screen.findAllByText(educator.name)).length).toBeGreaterThan(0);
  await waitFor(() => expect(window.location.hash).toBe("#/workspace/home"));
  fireEvent.click(screen.getByRole("button", { name: "Sign out", exact: true }));
  await screen.findByRole("heading", { name: "Welcome back to LinguaKids" });
  await waitFor(() => expect(window.location.hash).toBe("#/login"));
  expect(repo.signOut).toHaveBeenCalledTimes(1);
});

it("preserves an initial verified recovery callback and returns administrators to their own login after completion", async () => {
  const repo = repository({
    session: { user: { id: user.id } },
    recovery: true,
  });
  render(<App repository={repo} />);
  await screen.findByRole("heading", { name: "Choose your new password" });
  expect(screen.getByLabelText("New password", {exact:true}).type).toBe("password");
  await waitFor(() => expect(window.location.hash).toBe("#/reset-password"));
  fireEvent.change(screen.getByLabelText("New password", { exact: true }), {
    target: { value: "New-fixture-password!2" },
  });
  fireEvent.change(screen.getByLabelText("Confirm password", { exact: true }), {
    target: { value: "New-fixture-password!2" },
  });
  fireEvent.submit(
    screen.getByRole("button", { name: "Save new password" }).closest("form"),
  );
  await screen.findByRole("heading", { name: "Administrator login" });
  expect(repo.updatePassword).toHaveBeenCalledWith("New-fixture-password!2");
  expect(screen.getByRole("textbox", {name:"Email"}).value).toBe(user.email);
  expect(screen.getByLabelText("Password", {exact:true}).value).toBe("");
  expect(screen.getByText("Your password has been changed. Log in with your new password.")).toBeTruthy();
});
it("keeps a signed-out visitor out of administrator data", async () => {
  window.location.hash = "#/workspace/ai";
  const repo = repository();
  render(<App repository={repo} />);
  await screen.findByRole("heading", { name: "Welcome back to LinguaKids" });
  expect(window.location.hash).toBe("#/login");
});
it("opens educator registration from the unlock page without clearing the device lock", async () => {
  localStorage.setItem("linguakids.adult_locked", "true");
  window.location.hash = "#/adult-unlock";
  render(<App repository={repository()} />);
  fireEvent.click(await screen.findByRole("link", { name: "Create your LinguaKids account" }));
  await screen.findByRole("textbox", { name: "Full name" });
  fireEvent.click(screen.getByRole("link", { name: "Already registered? Log in" }));
  await screen.findByRole("heading", { name: "Return to adult controls" });
  expect(localStorage.getItem("linguakids.adult_locked")).toBe("true");
});
it("protects an active student session from account changes through registration", async () => {
  localStorage.setItem("linguakids.adult_locked", "true");
  sessionStorage.setItem("linguakids.react.child", JSON.stringify({ token: "child-fixture", owner_id: "teacher-fixture" }));
  window.location.hash = "#/adult-unlock";
  const repo = repository();
  render(<App repository={repo} />);
  fireEvent.click(await screen.findByRole("link", { name: "Create your LinguaKids account" }));
  await screen.findByText(/exit the current student session/i);
  expect(screen.queryByRole("textbox", { name: "Full name" })).toBeNull();
  expect(repo.register).not.toHaveBeenCalled();
});
it("uses an active email when verifying educator controls", async () => {
  window.location.hash = "#/adult-unlock";
  const repo = repository();
  render(<App repository={repo} />);
  fireEvent.change(await screen.findByRole("textbox", { name: "Account email" }), {
    target: { value: "teacher@school.edu.ph" },
  });
  fireEvent.change(screen.getByLabelText("Password", { exact: true }), { target: { value: "fixture-password" } });
  fireEvent.click(screen.getByRole("button", { name: "Verify account and exit" }));
  await screen.findByText("Incorrect email or password.");
  expect(repo.signIn).toHaveBeenCalledExactlyOnceWith("teacher@school.edu.ph", "fixture-password");
});

it('offers every grade 1–6 without checking for existing teachers',async()=>{
  window.location.hash='#/register';const repo=repository();
  repo.registrationGrades=vi.fn(async()=>[1,2,3,4,5,6].map(grade_level=>({grade_level,occupied:grade_level===1})));
  render(<App repository={repo}/>);
  fireEvent.click(await screen.findByRole('link',{name:'Educator',exact:true}));
  const picker=screen.getByRole('combobox',{name:'Grade you teach'});
  expect(Array.from(picker.options).slice(1).map(option=>[option.value,option.disabled])).toEqual(
    [1,2,3,4,5,6].map(grade=>[String(grade),false]),
  );
  fireEvent.change(picker,{target:{value:'1'}});
  expect(picker.value).toBe('1');
  expect(repo.registrationGrades).not.toHaveBeenCalled();
});
it('registers the student tab through a parent account with a named grade-level profile',async()=>{
  window.location.hash='#/register?role=parent';
  const repo=repository();
  render(<App repository={repo}/>);
  fireEvent.change(await screen.findByLabelText("Parent or guardian’s name"), {target:{value:"Fixture Parent"}});
  fireEvent.change(screen.getByLabelText("Parent or guardian’s email",{exact:true}), {target:{value:"parent@school.edu.ph"}});
  await chooseRole("parent");
  fireEvent.change(screen.getByLabelText("Child’s name"), {target:{value:"  Sample   Learner  "}});
  fireEvent.change(screen.getByRole("combobox",{name:"Your child's grade"}), {target:{value:"5"}});
  const password = screen.getByLabelText("Password",{exact:true});
  const confirmation = screen.getByLabelText("Confirm password");
  fireEvent.change(password, {target:{value:"Fixtureonlyletters"}});
  fireEvent.change(confirmation, {target:{value:"Fixtureonlyletters"}});
  fireEvent.click(screen.getByRole("checkbox",{name:/use student profiles responsibly/}));
  fireEvent.click(screen.getByRole("button",{name:"Create Account"}));
  await screen.findByRole("alert");
  expect(repo.register).not.toHaveBeenCalled();
  fireEvent.change(password, {target:{value:"Fixture-password!2"}});
  fireEvent.change(confirmation, {target:{value:"Fixture-password!2"}});
  fireEvent.click(screen.getByRole("button",{name:"Create Account"}));
  await screen.findByRole("heading",{name:"Check your email"});
  expect(repo.register).toHaveBeenCalledExactlyOnceWith({
    name:"Fixture Parent", email:"parent@school.edu.ph", password:"Fixture-password!2",
    signup_role:"parent",  grade_levels:[5], student_name:"Sample Learner",
  });
});
it('keeps a failed recovery request editable and does not claim an email was sent',async()=>{
  window.location.hash='#/forgot-password';const repo=repository();
  repo.resetEmail.mockRejectedValueOnce(new Error('Email delivery is currently unavailable. Contact your administrator for help.'));
  render(<App repository={repo}/>);
  fireEvent.change(await screen.findByRole('textbox',{name:'Account email'}),{target:{value:'teacher@school.edu.ph'}});
  fireEvent.click(screen.getByRole('button',{name:'Send reset link'}));
  await screen.findByText('Email delivery is currently unavailable. Contact your administrator for help.');
  expect(screen.queryByRole('heading',{name:'Check your email'})).toBeNull();
  expect(screen.getByRole('button',{name:'Send reset link'}).disabled).toBe(false);
});
it("offers Google only for login and opens administrator sign-in from the role choices", async () => {
  window.location.hash = "#/login?role=educator";
  const repo = repository();
  repo.signInWithGoogle = vi.fn().mockResolvedValue(undefined);
  render(<App repository={repo}/>);
  fireEvent.click(await screen.findByRole("button",{name:"Continue with Google"}));
  await waitFor(() => expect(repo.signInWithGoogle).toHaveBeenCalledWith(expect.any(AbortSignal), "educator"));
  fireEvent.click(screen.getAllByRole("link", {name:"Register", exact:true})[0]);
  await screen.findByRole("heading",{name:"Create your LinguaKids account"});
  expect(screen.queryByRole("button",{name:"Continue with Google"})).toBeNull();
  expect(screen.queryByRole("link",{name:"Administrator login"})).toBeNull();
  fireEvent.click(screen.getAllByRole("link",{name:"Log In",exact:true})[0]);
  fireEvent.click(await screen.findByRole("link",{name:"Administrator login",exact:true}));
  await screen.findByRole("heading",{name:"Administrator login",exact:true});
  expect(screen.queryByRole("button",{name:"Continue with Google"})).toBeNull();
});

it("returns the removed Google setup page to sign-in", async () => {
  window.location.hash = "#/google-setup";
  render(<App repository={repository()}/>);
  await screen.findByRole("heading",{name:"Welcome back to LinguaKids"});
  expect(window.location.hash).toBe("#/login");
  expect(screen.queryByLabelText("Full name")).toBeNull();
});

async function chooseRole(role) {
  const accountType = screen.queryByRole("combobox", {name: "Account type"});
  if (accountType) fireEvent.change(accountType, {target: {value: role}});
  else fireEvent.click(screen.getByRole("link", {name: role === "parent" ? "Student" : "Educator", exact: true}));
  expect(screen.queryByRole("combobox", {name: "City or municipality"})).toBeNull();
  expect(screen.queryByRole("combobox", {name: "Elementary school"})).toBeNull();
}

it("opens a parent's own learning missions and keeps the educator workspace guarded", async () => {
  window.location.hash = "#/login";
  const parent = {...user, role:"parent", name:"Fixture Parent", school_name:"Calapan Central School", grade_levels:[5]};
  const repo = repository();
  repo.signIn = vi.fn(async () => {
    repo.publishLogin(parent);
    return parent;
  });
  repo.snapshot = vi.fn();
  repo.rpc = vi.fn(async () => ({token:"parent-child-fixture", child:{nickname:"Explorer", grade_level:5}}));
  repo.studentRpc = vi.fn(async () => { throw new Error("Fixture learner session"); });
  render(<App repository={repo}/>);
  fireEvent.change(await screen.findByRole("textbox",{name:"Email or Username"}),{target:{value:"parent@sample.edu.ph"}});
  fireEvent.change(screen.getByLabelText("Password",{exact:true}),{target:{value:"Fixture-river!27"}});
  fireEvent.click(screen.getByRole("button",{name:"Sign In"}));
  expect(screen.queryByRole("button",{name:"Open learning missions"})).toBeNull();
  await waitFor(() => expect(window.location.hash).toBe("#/student"));
  expect(repo.rpc).toHaveBeenCalledExactlyOnceWith("open_parent_learning_session");
  expect(repo.snapshot).not.toHaveBeenCalled();
  expect(JSON.parse(sessionStorage.getItem("linguakids.react.child")).family).toBe(true);
});
