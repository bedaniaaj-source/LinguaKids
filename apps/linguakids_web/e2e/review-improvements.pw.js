import {expect} from "@playwright/test";
import {test} from "./workspace-test";

test.beforeEach(async ({page}) => {
  await page.route("**/config.json", route=>route.fulfill({json:{PREVIEW:true}}));
  await page.goto("/#/login");
});

test("Grade 6 quiz choices stay inside their buttons at a large text size", async ({page,isMobile}) => {
  if(isMobile) await page.setViewportSize({width:320,height:568});
  await page.getByRole("button",{name:"Educator",exact:true}).click();
  await page.goto("/#/workspace/settings");
  await page.getByRole("combobox",{name:"Text size"}).selectOption("1.5");
  await page.getByRole("button",{name:"Save preferences"}).click();
  await expect(page.locator("html")).toHaveCSS("font-size","24px");
  await page.goto("/#/workspace/quizzes");
  await page.getByRole("searchbox",{name:"Search",exact:true}).fill("Read the message in a poster");
  const card=page.locator(".material-card").filter({hasText:"Read the message in a poster"});
  await card.getByRole("button",{name:"Preview",exact:true}).click();
  const quiz=page.getByRole("dialog",{name:/Read the message in a poster/});
  await expect(quiz.locator(".teacher-document")).toBeVisible();
  await expect(quiz.getByRole("button",{name:"Download worksheet"})).toBeVisible();
  await quiz.getByRole("button",{name:"Try quiz",exact:true}).click();
  const answer=quiz.getByRole("button",{name:"C. turn off the tap after use"});
  await expect(answer).toBeVisible();
  await expect(quiz.locator(".answer-text")).toHaveCount(3);
  expect(await quiz.locator(".answer-text").evaluateAll(options=>options.every(option=>{
    const range=document.createRange();
    range.selectNodeContents(option);
    const button=option.closest("button").getBoundingClientRect();
    return [...range.getClientRects()].every(line=>line.bottom<=button.bottom && line.right<=button.right);
  }))).toBe(true);
  await answer.click();
  await expect(answer).toHaveAttribute("aria-pressed","true");
});

test("the teaching library opens document-style previews at a large text size", async ({page,isMobile})=>{
  if(isMobile) await page.setViewportSize({width:320,height:568});
  await page.getByRole("button",{name:"Educator",exact:true}).click();
  await page.goto("/#/workspace/settings");
  await page.getByRole("combobox",{name:"Text size"}).selectOption("1.5");
  await page.getByRole("button",{name:"Save preferences"}).click();
  await expect(page.locator("html")).toHaveCSS("font-size","24px");
  for (const section of ["lessons", "stories", "activities", "quizzes", "resources"]) {
    await page.goto(`/#/workspace/${section}`);
    const list = page.locator(".teaching-library-list");
    await expect(list.locator(".teaching-library-icon").first()).toBeVisible();
    await expect(list.locator(".material-cover")).toHaveCount(0);
    await list.getByRole("button",{name:"Preview",exact:true}).first().click();
    const dialog = page.getByRole("dialog");
    const module = dialog.locator(".teacher-document");
    await expect(module).toBeVisible();
    expect(await dialog.evaluate(element => element.scrollWidth <= element.clientWidth + 1), section).toBe(true);
    await expect(module.locator(".story-art")).toHaveCount(0);
    if (section === "lessons" || section === "stories") {
      await expect(module.locator(".teacher-document-passages").first()).toBeVisible();
    }
    await page.getByRole("dialog").locator(".modal-head").getByRole("button",{name:"Close"}).click();
  }
});

test("educator and admin analytics shortcuts reach working reports", async ({page})=>{
  await page.getByRole("button",{name:"Educator",exact:true}).click();
  const activity = page.getByRole("region",{name:"Learning activity"});
  await activity.getByRole("combobox",{name:"Date range"}).selectOption("14");
  await expect(activity.getByRole("button")).toHaveCount(14);
  await activity.getByRole("button").last().click();
  await expect(activity.getByRole("button").last()).toHaveAttribute("aria-pressed","true");
  await page.getByRole("button",{name:"Class analytics",exact:true}).click();
  await expect(page.getByRole("region",{name:"Class learning analytics"})).toBeVisible();
  await page.getByRole("button",{name:"Back to mission results"}).click();
  await expect(page.getByRole("region",{name:"Mission results"})).toBeVisible();
  await page.goto("/#/login");
  await page.getByRole("button",{name:"Administrator",exact:true}).click();
  await page.getByRole("link",{name:/Reading analytics/}).click();
  await expect(page).toHaveURL(/view=participation&report=reading/);
  await page.getByRole("combobox",{name:"Grade filter"}).selectOption("6");
  await expect(page).toHaveURL(/report=reading&grade=6/);
  await expect(page.getByRole("heading",{name:"School reading assessments"})).toBeVisible();
});

test("material pagination stays above results and keeps the current scroll position", async ({page}) => {
  await page.getByRole("button",{name:"Administrator",exact:true}).click();
  await page.goto("/#/workspace/resources");
  const pages = page.getByRole("navigation",{name:"Material pages"});
  const grid = page.locator(".material-grid");
  await expect(pages).toBeVisible();
  await pages.scrollIntoViewIfNeeded();
  const before = await page.evaluate(() => window.scrollY);
  const first = await grid.locator("h3").first().textContent();
  await pages.getByRole("button",{name:"Next page"}).click();
  await expect(pages.getByRole("combobox",{name:"Jump to page"})).toHaveValue("2");
  await expect(grid.locator("h3").first()).not.toHaveText(first);
  expect(Math.abs(await page.evaluate(() => window.scrollY) - before)).toBeLessThan(8);
});

test("the dashboards give direct access to learner results and grade reports", async ({page,isMobile}) => {
  if (isMobile) await page.setViewportSize({width: 360, height: 740});
  await page.getByRole("button", {name: "Educator", exact: true}).click();
  const results = page.getByRole("region", {name: "Mission results"});
  const student = results.getByRole("link").filter({hasText: "Grade 1"}).first();
  await expect(student).toBeVisible();
  expect(await results.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
  await student.click();
  const record = page.getByRole("dialog", {name: /learning journey/});
  await expect(record).toBeVisible();
  await record.getByRole("link", {name: "Open learner gradebook"}).click();
  await expect(page).toHaveURL(/workspace\/reports\?student=/);
  await page.goto("/#/login");
  await page.getByRole("button", {name: "Administrator", exact: true}).click();
  await page.getByRole("link", {name: "Grade 6 reading report", exact:true}).click();
  await expect(page).toHaveURL(/view=participation&report=school&grade=6/);
  await expect(page.getByRole("combobox", {name: "Grade filter"})).toHaveValue("6");
  await expect(page.getByRole("heading",{name:"School reading assessments"})).toBeVisible();
  await expect(page.getByRole("link",{name:"Teacher accounts"})).toHaveAttribute("href","#/workspace/educators?grade=6");
});

test("the bundled OCR reads a book title before sending a text-only catalog lookup", async ({page})=>{
  let bookQuery;
  await page.route("https://openlibrary.org/search.json?*",route=>{
    bookQuery=route.request();
    return route.fulfill({json:{docs:[{key:"/works/OL1622789W",title:"Noli Me Tangere",author_name:["José Rizal"]}]}});
  });
  await page.getByRole("button",{name:"Educator",exact:true}).click();
  await page.goto("/#/workspace/translator");
  await page.getByRole("button",{name:"Camera & photos"}).click();
  await page.getByRole("button",{name:"Labels & references"}).click();
  const cover=await page.evaluate(()=>{
    const canvas=document.createElement("canvas");
    canvas.width=900;canvas.height=400;
    const drawing=canvas.getContext("2d");
    drawing.fillStyle="white";drawing.fillRect(0,0,900,400);
    drawing.fillStyle="black";drawing.font="bold 72px Arial";drawing.fillText("NOLI ME TANGERE",45,200);
    return canvas.toDataURL("image/png").split(",")[1];
  });
  await page.getByLabel("Choose a photo of objects").setInputFiles({
    name:"sample-cover.png",mimeType:"image/png",buffer:Buffer.from(cover,"base64"),
  });
  await expect(page.getByLabel("Book title or ISBN",{exact:true})).toHaveValue(/NOLI ME TANGERE/i,{timeout:35_000});
  expect(bookQuery).toBeUndefined();
  await page.getByRole("button",{name:"Search references",exact:true}).click();
  await expect(page.getByRole("heading",{name:"Noli Me Tangere",exact:true})).toBeVisible();
  expect(new URL(bookQuery.url()).searchParams.get("title")).toBe("NOLI ME TANGERE");
  expect(bookQuery.method()).toBe("GET");
  expect(bookQuery.postData()).toBeNull();
});

test("the bundled OCR recognizes a printed AlcoPlus label without a network lookup", async ({page, isMobile})=>{
  test.skip(isMobile, "Desktop OCR workflow");
  const externalRequests = [];
  await page.route("**/*", route => {
    if (new URL(route.request().url()).origin === new URL(page.url()).origin) return route.fallback();
    externalRequests.push(route.request().url());
    return route.abort();
  });
  await page.getByRole("button",{name:"Educator",exact:true}).click();
  await page.goto("/#/workspace/translator");
  await page.getByRole("button",{name:"Camera & photos"}).click();
  await page.getByRole("button",{name:"Labels & references"}).click();
  const label = await page.evaluate(()=>{
    const image = document.createElement("canvas");
    image.width=900;image.height=360;
    const drawing = image.getContext("2d");
    drawing.fillStyle = "white";
    drawing.fillRect(0,0,image.width,image.height);
    drawing.fillStyle = "black";
    drawing.font = "bold 84px Arial";
    drawing.fillText("ALCOPLUS",60,125);
    drawing.font = "bold 58px Arial";
    drawing.fillText("ETHYL ALCOHOL",60,235);
    return image.toDataURL("image/png").split(",")[1];
  });
  await page.getByLabel("Choose a photo of objects").setInputFiles({
    name:"printed-alcohol-label.png",mimeType:"image/png",buffer:Buffer.from(label,"base64"),
  });
  await expect(page.getByLabel("Product label or poster title")).toHaveValue(/ALCOPLUS.*ETHYL ALCOHOL/i,{timeout:35_000});
  await page.getByRole("button",{name:"Search references",exact:true}).click();
  await expect(page.getByRole("heading",{name:"AlcoPlus",exact:true})).toBeVisible();
  await expect(page.getByText(/Tugma sa label: etil na alkohol/)).toBeVisible();
  expect(externalRequests).toEqual([]);
});
