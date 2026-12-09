import {expect as assertion} from "@playwright/test";
import {test} from "./workspace-test";

const expect = assertion.configure({timeout:20_000});

const id = "e9857580-29cc-4059-8fe1-fed50a36ba80";
const email = "browser-parent@school.edu.ph";
const password = "Browser-fixture!21";
const learner = {id:"child-fixture", nickname:"Explorer", avatar_key:"tarsier", grade_level:6, preferences:{sound:false}};
const entry = {id:"first-lesson", title:"First learning mission", status:"locked", steps:[], completed:0, total:1};
const encode = value => Buffer.from(JSON.stringify(value)).toString("base64url");

async function useParentFixture(context, baseURL, flow) {
  const provider = flow === "google" ? "google" : "email";
  const user = {
    id, email, email_confirmed_at:"2026-12-02T00:00:00Z",
    app_metadata:{provider}, user_metadata:{full_name:"Test Parent"}, identities:[{id, provider}],
  };
  const session = {
    access_token:`${encode({alg:"HS256",typ:"JWT"})}.${encode({sub:id,exp:Math.floor(Date.now() / 1000) + 3600})}.fixture`,
    token_type:"bearer", refresh_token:"fixture-refresh", expires_in:3600, user,
  };
  // Email confirmation has already created the profile. New Google accounts finish
  // enrollment once before the app can open their learning profile.
  let profile = flow === "google" ? null : parentProfile(6);
  let studentName = learner.nickname;
  const calls = {signup:[], authorize:[], exchange:[], open:0, close:0, onBoard:[]};
  const endpoint = {
    "/auth/v1/signup": async route => {
      calls.signup.push(route.request().postDataJSON().data);
      studentName = calls.signup.at(-1).student_name ?? learner.nickname;
      return route.fulfill({json:{id, email, identities:[{id}]}});
    },
    "/auth/v1/authorize": route => {
      const url = new URL(route.request().url());
      calls.authorize.push(url.searchParams);
      const next = new URL(url.searchParams.get("redirect_to"));
      next.searchParams.set("code", "chooser-code");
      if (next.origin !== baseURL) throw new Error("Unexpected callback origin");
      return route.fulfill({contentType:"text/html",
        body:`<!doctype html><script>location.replace(${JSON.stringify(next.href)})</script>`});
    },
    "/auth/v1/user": route => {
      expect(route.request().method()).toBe("GET");
      return route.fulfill({json:user});
    },
    "/auth/v1/token": route => {
      calls.exchange.push(route.request().postDataJSON());
      return route.fulfill({json:session});
    },
    "/auth/v1/logout": route => route.fulfill({status:204}),
    "/rest/v1/profiles": route => route.fulfill({json:profile}),
    "/rest/v1/rpc/finish_google_school_signup": route => {
      const inputs = route.request().postDataJSON();
      calls.onBoard.push(inputs);
      profile = parentProfile(inputs.p_grade);
      studentName = inputs.p_student_name ?? learner.nickname;
      return route.fulfill({status:204});
    },
    "/rest/v1/rpc/open_parent_learning_session": route => {
      calls.open++;
      return route.fulfill({json:{token:"parent-learner-fixture", child:{...learner,nickname:studentName,grade_level:profile.registered_grade}}});
    },
    "/rest/v1/rpc/close_child_session": route => {
      expect(route.request().postDataJSON()).toEqual({p_token:"parent-learner-fixture"});
      calls.close++;
      return route.fulfill({status:204});
    },
    "/rest/v1/rpc/student_adventure_state": route => route.fulfill({json:{
      child:{...learner,nickname:studentName,grade_level:profile.registered_grade}, stars:0, materials:[], home_curriculum:true,
      adventure:{revision:1,tutorial_status:"required",stages:[entry]},
    }}),
  };
  await context.route("**/*", async route => {
    const {origin, pathname} = new URL(route.request().url());
    if (origin !== baseURL) return route.abort();
    if (pathname === "/config.json") return route.fulfill({json:{
      SUPABASE_URL:baseURL + "/test-auth",
      SUPABASE_PUBLISHABLE_KEY:"sb_publishable_browser_test",
    }});
    if (pathname.startsWith("/test-auth/")) {
      const mocked = endpoint[pathname.slice("/test-auth".length)];
      return mocked ? mocked(route) : route.fulfill({json:{}});
    }
    return route.continue();
  });
  return calls;
}

function parentProfile(grade) {
  return {
    id, email, role:"parent", name:"Test Parent", school_name:"Calapan Central School",
    status:"active", registered_grade:grade, grade_levels:[grade],
  };
}

async function chooseSchoolAndGrade(page, grade) {
  await page.getByRole("combobox",{name:"Account type"}).selectOption("parent");
  await page.getByRole("combobox",{name:"City or municipality"}).selectOption("City of Calapan");
  await page.getByRole("combobox",{name:"Elementary school"}).selectOption("111536");
  await page.getByRole("combobox",{name:"Your child's grade"}).selectOption(String(grade));
}

async function expectLearning(page, grade) {
  await expect(page).toHaveURL(/#\/student$/);
  const map = page.getByTestId("adventure-map");
  await expect(map).toBeVisible();
  await expect(map.getByText(new RegExp(`(?:Grade|Baitang) ${grade}`))).toBeVisible();
  await expect(page.getByRole("button",{name:"Open learning missions"})).toHaveCount(0);
  await expect(page.getByRole("button",{name:/Back to teacher|Bumalik sa guro/i})).toHaveCount(0);
}

test("parent registration hands confirmed email signup directly to the child's grade", async ({context, page, baseURL}) => {
  const calls = await useParentFixture(context,baseURL,"email");
  await page.goto("/#/family");
  await expect(page.getByRole("heading", {name:"Learn at home", exact:true})).toBeVisible();
  await page.getByRole("link", {name:"Create a parent account", exact:true}).click();
  await expect(page.getByRole("combobox", {name:"Account type"})).toHaveValue("parent");
  await chooseSchoolAndGrade(page,6);
  await page.getByRole("textbox",{name:"Child’s name",exact:true}).fill("Lea Santos");
  await page.getByRole("textbox",{name:"Full name"}).fill("Test Parent");
  await page.getByRole("textbox",{name:"Email"}).fill(email);
  await page.getByLabel("Password",{exact:true}).fill(password);
  await page.getByLabel("Confirm password",{exact:true}).fill(password);
  await page.getByRole("checkbox").check();
  await page.getByRole("button",{name:"Create account & verify email"}).click();
  await expect(page.getByRole("heading",{name:"Check your email"})).toBeVisible();
  expect(calls.signup[0]).toMatchObject({signup_role:"parent",grade_levels:[6],deped_school_id:"111536",student_name:"Lea Santos"});
  expect(calls.open).toBe(0);

  await page.goto("/?code=confirm-fixture");
  await expectLearning(page,6);
  await expect(page.getByTestId("adventure-map").getByText("Lea Santos",{exact:true})).toBeVisible();
  await expect.poll(() => calls.exchange[0]?.auth_code).toBe("confirm-fixture");
  expect(calls.open).toBe(1);
  await page.reload();
  await expectLearning(page,6);
  expect(calls.open).toBe(1);
  await page.getByRole("button",{name:/^Progress$|^Progreso$/}).click();
  const progress = page.getByRole("dialog",{name:/Learning progress|Progreso sa pag-aaral/});
  await expect(progress.getByText(/Missions completed|Mga misyong natapos/)).toBeVisible();
  await progress.getByText(/Reading preferences|Mga kagustuhan sa pagbabasa/).click();
  await progress.getByRole("combobox",{name:/Text size|Laki ng teksto/}).selectOption("1.25");
  await expect(page.locator("html")).toHaveCSS("font-size","20px");
  await progress.getByRole("combobox",{name:/Preferred language|Gustong wika/}).selectOption("en");
  await progress.getByRole("button",{name:"Close",exact:true}).click();
  await page.reload();
  await expectLearning(page,6);
  await expect(page.locator("html")).toHaveCSS("font-size","20px");
  await page.getByRole("button",{name:/Start tutorial|Simulan ang tutorial/}).click();
  await expect(page.locator(".tutorial-workspace")).toBeVisible();
  await expect(page.getByRole("button",{name:/^(Next|Susunod)/})).toBeInViewport();
  await page.getByRole("button",{name:/Back to map|Bumalik sa mapa/}).click();
  const reminder = page.getByRole("dialog",{name:/Pagsasalin araw-araw|Daily translation/i});
  if (await reminder.isVisible()) await reminder.getByRole("button",{name:/Mamaya|Later/}).click();
  const shortcuts = page.getByRole("navigation",{name:/Adventure shortcuts|Mga shortcut sa pakikipagsapalaran/});
  await shortcuts.getByRole("button",{name:/Camera & photos|Camera at larawan/}).click();
  const photos = page.getByRole("dialog",{name:/Camera & photos|Camera at larawan/});
  await expect(photos.getByRole("button",{name:/Open camera|Buksan ang camera/})).toBeInViewport();
  await photos.getByRole("button",{name:/^Close$|^Isara$/}).click();
  await page.getByRole("button",{name:/^More$|^Iba pa$/}).click();
  await page.getByRole("button",{name:/Log out|Mag-log out/}).click();
  await expect(page).toHaveURL(/#\/login\?mode=family$/);
  await expect.poll(() => calls.close).toBe(1);
  await expect(page.getByLabel("Password",{exact:true})).toBeVisible();
});

test("continue with Google finishes parent onboarding and opens the student's grade", async ({context, page, baseURL, isMobile}) => {
  const calls = await useParentFixture(context,baseURL,"google");
  await page.goto("/#/register");
  const google = page.getByRole("button",{name:"Continue with Google"});
  if (isMobile) {
    await google.click();
  } else {
    const opened = page.waitForEvent("popup");
    await google.click();
    await opened;
  }
  await expect(page.getByRole("heading",{name:"Finish your LinguaKids profile"})).toBeVisible();
  expect(calls.authorize[0].get("prompt")).toBe("select_account");
  expect(calls.exchange).toHaveLength(1);
  expect(calls.exchange[0].auth_code).toBe("chooser-code");
  await chooseSchoolAndGrade(page,3);
  await page.getByRole("textbox",{name:"Child’s name",exact:true}).fill("Rio");
  await expect(page.getByLabel("Account password",{exact:true})).toHaveCount(0);
  await page.getByRole("button",{name:"Start learning",exact:true}).click();
  await expectLearning(page,3);
  expect(calls.onBoard[0]).toMatchObject({p_role:"parent",p_grade:3,p_school_id:"111536",p_student_name:"Rio"});
  await expect(page.getByTestId("adventure-map").getByText("Rio",{exact:true})).toBeVisible();
  expect(calls.open).toBe(1);
});

test("home learning offers its own grade missions and keeps their progress on return", async ({page}) => {
  await page.route("**/config.json", route => route.fulfill({json:{PREVIEW:true}}));
  await page.goto("/#/login");
  await page.getByRole("combobox",{name:"Home learning grade"}).selectOption("4");
  await page.getByRole("button",{name:"Learn at home",exact:true}).click();
  await expectLearning(page,4);
  const reminder = page.getByRole("dialog",{name:/Pagsasalin araw-araw|Daily translation/i});
  await reminder.getByRole("button",{name:/Mamaya|Later/}).click();
  await expect(page.getByRole("heading",{name:/Home missions|Mga misyon sa bahay/})).toBeVisible();
  const map = page.getByTestId("adventure-map");
  const pages = map.getByRole("navigation",{name:/Mission levels|Mga antas ng misyon/});
  expect(await pages.getByRole("button").count()).toBeGreaterThanOrEqual(4);
  await expect(pages.getByRole("button",{name:/Labels in the Pantry/})).toBeVisible();
  await expect(pages.getByRole("button",{name:/A Quiet Reading Corner/})).toBeVisible();
  await expect(pages.getByRole("button",{name:/Two Market Lists/})).toBeVisible();

  await map.getByRole("button",{name:/Start tutorial|Simulan ang tutorial/}).click();
  const tutorial = page.locator(".tutorial-workspace");
  const next = tutorial.getByRole("button",{name:/^(Next|Susunod)$/});
  await next.click();
  await next.click();
  await tutorial.getByRole("button",{name:/Finish tutorial|Tapusin ang tutorial/}).click();
  await expect(map).toBeVisible();
  await page.reload();
  await expectLearning(page,4);
  await expect(map.getByRole("button",{name:/Start tutorial|Simulan ang tutorial/})).toHaveCount(0);
  await map.getByRole("button",{name:/^Progress$|^Progreso$/}).click();
  await expect(page.getByRole("button",{name:/Class ranking|Ranking ng klase/})).toHaveCount(0);
  await page.goto("/#/login");
  await page.getByRole("combobox",{name:/Home learning grade|Baitang para sa pag-aaral sa bahay/}).selectOption("6");
  await page.getByRole("button",{name:/Learn at home|Matuto sa bahay/,exact:true}).click();
  await expectLearning(page,6);
  await reminder.getByRole("button",{name:/Mamaya|Later/}).click();
  await expect(pages.getByRole("button",{name:/A Notice on the Fridge/})).toBeVisible();
  await expect(pages.getByRole("button",{name:/Labels in the Pantry/})).toHaveCount(0);
});
