import {expect} from "@playwright/test";
import {test} from "./workspace-test";

test("school selection and Grade 6 registration for a parent and educator", async ({page, baseURL}) => {
  const submissions = [];
  await page.route("**/*", async route => {
    const {origin, pathname} = new URL(route.request().url());
    if (origin !== baseURL) return route.abort();
    if (pathname === "/config.json") return route.fulfill({json:{
      SUPABASE_URL: baseURL + "/test-auth",
      SUPABASE_PUBLISHABLE_KEY: "sb_publishable_browser_test",
    }});
    if (pathname === "/test-auth/auth/v1/signup") {
      submissions.push(route.request().postDataJSON());
      return route.fulfill({json: {id:"browser-user", identities:[{id:"browser-identity"}]}});
    }
    return route.continue();
  });

  const school = page.getByRole("combobox", {name:"Elementary school"});
  const municipality = page.getByRole("combobox", {name:"City or municipality"});
  for (const role of ["parent", "educator"]) {
    await page.goto("/#/login",{waitUntil:"domcontentloaded"});
    await expect(page.getByRole("button",{name:"Continue with Google"})).toBeVisible();
    await page.getByRole("link",{name:"Create your LinguaKids account"}).click();
    await expect(school).toBeDisabled();
    const google = page.getByRole("button",{name:"Continue with Google"});
    const register = page.getByRole("button",{name:"Create account & verify email"});
    await expect.poll(() => google.locator("img").evaluate(image => image.naturalWidth)).toBeGreaterThan(0);
    const googlePosition = await google.boundingBox();
    const registerPosition = await register.boundingBox();
    expect(googlePosition.y).toBeGreaterThan(registerPosition.y + registerPosition.height);
    expect(googlePosition.height).toBeGreaterThanOrEqual(44);
    await page.getByRole("combobox",{name:"Account type"}).selectOption(role);
    const grades = page.getByRole("combobox",{name:role === "parent" ? "Your child's grade" : "Grade you teach"});
    await expect(grades.locator("option")).toHaveText([
      "Select a grade", "Grade 1", "Grade 2", "Grade 3", "Grade 4", "Grade 5", "Grade 6",
    ]);
    await expect(municipality.locator("option")).toHaveCount(16);
    await grades.selectOption("6");
    await municipality.selectOption("Bansud");
    await school.selectOption("110361");
    await municipality.selectOption("City of Calapan");
    await expect(school).toHaveValue("");
    await school.selectOption("111536");
    await page.getByRole("textbox",{name:"Full name"}).fill("Browser Fixture");
    const studentName = page.getByRole("textbox",{name:"Child’s name",exact:true});
    if (role === "parent") await studentName.fill("Mika");
    else await expect(studentName).toHaveCount(0);
    await page.getByRole("textbox",{name:"Email"}).fill("browser-test@school.edu.ph");
    await page.getByLabel("Password",{exact:true}).fill("Browser-fixture!21");
    await page.getByLabel("Confirm password",{exact:true}).fill("Browser-fixture!21");
    await page.getByRole("checkbox").check();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.getByRole("button",{name:"Create account & verify email"}).click();
    await expect(page.getByRole("heading",{name:"Check your email"})).toBeVisible();
  }
  expect(submissions.map(request => request.data)).toEqual(
    ["parent","educator"].map(signup_role => ({
      name:"Browser Fixture", grade_levels:[6], signup_role, deped_school_id:"111536",
      ...(signup_role === "parent" ? {student_name:"Mika"} : {}),
    })),
  );
});
