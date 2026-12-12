import {expect as assertion} from "@playwright/test";
import {test} from "./workspace-test";

const expect = assertion.configure({timeout:15_000});

test("Grade 6 registration creates a parent account and educator registration opens sign-in", async ({page, baseURL}) => {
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

  await page.goto("/#/login",{waitUntil:"domcontentloaded"});
  const google = page.getByRole("button",{name:"Continue with Google"});
  await expect(google).toBeVisible();
  await expect.poll(() => google.locator("img").evaluate(image => image.naturalWidth)).toBeGreaterThan(0);
  await expect.poll(async () => (await google.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
  await page.getByRole("navigation",{name:"Account mode"}).getByRole("link",{name:"Register",exact:true}).click();
  const grades = page.getByRole("combobox",{name:"Your child's grade"});
  await expect(grades.locator("option")).toHaveText([
    "Select a grade", "Grade 1", "Grade 2", "Grade 3", "Grade 4", "Grade 5", "Grade 6",
  ]);
  await expect(page.getByRole("combobox")).toHaveCount(1);
  await grades.selectOption("6");
  await page.getByRole("textbox",{name:"Parent or guardian’s name"}).fill("Browser Fixture");
  await page.getByRole("textbox",{name:"Child’s name",exact:true}).fill("Mika");
  await page.getByRole("textbox",{name:"Parent or guardian’s email"}).fill("browser-test@school.edu.ph");
  await page.getByLabel("Password",{exact:true}).fill("Browser-fixture!21");
  await page.getByLabel("Confirm password",{exact:true}).fill("Browser-fixture!21");
  await page.getByRole("checkbox").check();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.getByRole("button",{name:"Create Account",exact:true}).click();
  await expect(page.getByRole("heading",{name:"Check your email"})).toBeVisible();
  expect(submissions.map(request => request.data)).toEqual([{
    name:"Browser Fixture", grade_levels:[6], signup_role:"parent", student_name:"Mika",
  }]);

  await page.goto("/#/register?role=educator");
  await expect(page).toHaveURL(/#\/login\?role=educator/);
  await expect(page.getByRole("button",{name:"Sign In",exact:true})).toBeVisible();
  await expect(page.getByRole("combobox",{name:"Your child's grade"})).toHaveCount(0);
  expect(submissions).toHaveLength(1);
});
