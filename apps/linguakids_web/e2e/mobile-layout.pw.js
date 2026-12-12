import {expect} from "@playwright/test";
import {test} from "./workspace-test";

const educatorPages = ["home","journey","lessons","plans","dictionary","translator","activities","stories","quizzes","sessions","students","resources","downloads","reports","settings"];
const adminPages = ["overview","educators","curriculum","resources","dictionary","ai","reports","announcements","settings","audit"];

async function noPageOverflow(page, name) {
  const size = await page.evaluate(() => ({
    viewport: document.documentElement.clientWidth,
    document: document.documentElement.scrollWidth,
  }));
  expect.soft(size.document,`${name} page width`).toBeLessThanOrEqual(size.viewport + 1);
}

test("public pages fit the viewport and the login remains usable", async ({page, baseURL, isMobile}) => {
  test.skip(!isMobile, "Phone layout");
  await page.route("**/config.json", route => route.fulfill({json:{
    SUPABASE_URL:baseURL + "/test-auth", SUPABASE_PUBLISHABLE_KEY:"sb_publishable_browser_test",
  }}));
  for (const route of ["","#/login","#/register","#/forgot-password","#/admin-login","#/adult-unlock"]) {
    await page.goto("/" + route);
    await expect(page.locator("main h1")).toBeVisible();
    await noPageOverflow(page, route || "Home");
  }
  await page.goto("/offline.html");
  await expect(page.getByRole("heading",{level:1})).toBeVisible();
  await noPageOverflow(page, "Offline Library");
});

test("the phone login keeps its form position with and without browser chrome", async ({page, baseURL, isMobile}) => {
  test.skip(!isMobile, "Phone layout");
  await page.route("**/config.json", route => route.fulfill({json:{
    SUPABASE_URL:baseURL + "/test-auth", SUPABASE_PUBLISHABLE_KEY:"sb_publishable_browser_test",
  }}));
  const card = page.locator(".glass-auth-card");
  const button = page.getByRole("button", {name:"Sign In", exact:true});
  for (const width of [360,393]) {
    await page.setViewportSize({width,height:675});
    await page.goto("/#/login?reauth=1&role=parent");
    await expect(button).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    const browser = await card.boundingBox();
    const browserButton = await button.boundingBox();

    await page.setViewportSize({width,height:750});
    const installed = await card.boundingBox();
    const installedButton = await button.boundingBox();
    // WebKit can round the same layout differently after a viewport resize.
    for (const dimension of ["x", "y", "width", "height"]) {
      expect(Math.abs(installed[dimension] - browser[dimension])).toBeLessThanOrEqual(1);
      expect(Math.abs(installedButton[dimension] - browserButton[dimension])).toBeLessThanOrEqual(1);
    }
    await expect(button).toBeInViewport();
    await noPageOverflow(page,"Standalone phone login");
  }
  await expect(page.getByRole("link",{name:"Administrator login",exact:true})).toBeInViewport();
  await page.getByRole("link",{name:"Administrator login",exact:true}).click();
  await expect(page.getByRole("heading",{name:"Administrator login",exact:true})).toBeVisible();
  await noPageOverflow(page,"Administrator phone login");
});

for (const [role, pages] of [["Educator",educatorPages],["Administrator",adminPages]]) {
  test(`${role} workspace destinations fit phone widths`, async ({page, isMobile}) => {
    test.skip(!isMobile, "Phone layout");
    test.setTimeout(100_000);
    await page.route("**/config.json", route => route.fulfill({json:{PREVIEW:true}}));
    await page.goto("/#/login");
    await page.getByRole("button",{name:role,exact:true}).click();
    await expect(page.locator(".workspace-header h1")).toBeVisible({timeout:15_000});
    for (const item of pages) {
      await page.goto("/#/workspace/" + item);
      await expect(page.locator(".workspace-main").first()).toBeVisible();
      await noPageOverflow(page, role + " " + item);
    }
    await expect(page.locator(".workspace-header-menu")).toBeHidden();
    const menu = page.getByRole("navigation",{name:"Quick navigation"}).getByRole("button",{name:"More tools"});
    await expect(menu).toBeInViewport();
    await menu.click();
    const drawer = page.getByRole("dialog",{name:"Workspace menu"});
    await expect(drawer).toBeVisible();
    await drawer.getByRole("button",{name:"Close menu"}).click();
    await expect(menu).toBeFocused();
  });
}

test("desktop workspace menu toggles the sidebar from the header", async ({page, isMobile}) => {
  test.skip(isMobile, "Desktop layout");
  await page.route("**/config.json", route => route.fulfill({json:{PREVIEW:true}}));
  await page.goto("/#/login");
  await page.getByRole("button",{name:"Administrator",exact:true}).click();
  const menu = page.locator(".workspace-header-menu");
  const navigation = page.locator("#workspace-navigation");
  await expect(menu).toBeInViewport();
  await expect(page.locator(".mobile-bottom-nav")).toBeHidden();
  await expect(navigation).toBeVisible();
  await menu.click();
  await expect(menu).toHaveAttribute("aria-expanded","false");
  await expect(navigation).toBeHidden();
  await menu.click();
  await expect(navigation).toBeVisible();
});

test("Gradebook quick actions and search fit on the first phone screen", async ({page, isMobile}) => {
  test.skip(!isMobile, "Phone layout");
  await page.setViewportSize({width:320,height:568});
  await page.route("**/config.json", route => route.fulfill({json:{PREVIEW:true}}));
  await page.goto("/#/login");
  await page.getByRole("button",{name:"Educator",exact:true}).click();
  const nav = page.getByRole("navigation",{name:"Quick navigation"});
  await nav.getByRole("link",{name:"Gradebook"}).click();
  await expect(nav.getByRole("link",{name:"Gradebook"})).toHaveAttribute("aria-current","page");
  await expect(page.getByRole("button",{name:"Export CSV"})).toBeInViewport({ratio:1});
  await expect(page.getByPlaceholder("Search students")).toBeInViewport({ratio:1});
  await expect(page.getByRole("button",{name:"Refresh records"})).toBeHidden();
  await page.locator(".gradebook-options > summary").click();
  await expect(page.getByRole("button",{name:"Copy CSV"})).toBeVisible();
  await page.getByRole("button",{name:"Refresh records"}).click();
  await expect(page.getByRole("button",{name:"Copy CSV"})).toBeHidden();
  await page.evaluate(()=>{
    Object.defineProperty(navigator,"clipboard",{value:{writeText:async()=>{throw new DOMException("Denied","NotAllowedError");}}});
  });
  await page.locator(".gradebook-options > summary").click();
  await page.getByRole("button",{name:"Copy CSV"}).click();
  await expect(page.getByText("Clipboard unavailable. Use Export CSV to download the records.")).toBeVisible();
  await noPageOverflow(page,"Gradebook");
});

test("the phone translator shows the submit button alongside the text entry", async ({page,isMobile}) => {
  test.skip(!isMobile, "Phone layout");
  await page.setViewportSize({width:320,height:568});
  await page.route("**/config.json",route=>route.fulfill({json:{PREVIEW:true}}));
  await page.goto("/#/login");
  await page.getByRole("button",{name:"Educator",exact:true}).click();
  await page.waitForURL("**/#/workspace/home");
  await page.goto("/#/workspace/translator");
  const input=page.getByRole("textbox",{name:"Text to translate"});
  await expect(input).toBeInViewport({ratio:1});
  await input.fill("The cat is on the mat.");
  const translate=page.getByRole("button",{name:"Translate",exact:true});
  await expect(translate).toBeEnabled();
  await expect(translate).toBeInViewport({ratio:1});
  const submitBar=await translate.boundingBox();
  const navigation=await page.getByRole("navigation",{name:"Quick navigation"}).boundingBox();
  expect(submitBar.y+submitBar.height).toBeLessThanOrEqual(navigation.y);
  await noPageOverflow(page,"Text translation");
});

test("student map shortcuts, camera and tutorial stay usable on a narrow phone", async ({page, isMobile}) => {
  test.skip(!isMobile, "Phone layout");
  await page.setViewportSize({width:320,height:568});
  await page.addInitScript(() => {
    let cameraAttempts = 0;
    Object.defineProperty(navigator, "mediaDevices", {
      value: {getUserMedia: async () => {
        if (++cameraAttempts === 1) throw new DOMException("Permission denied", "NotAllowedError");
        return {getTracks: () => [{stop() {}}]};
      }},
    });
    Object.defineProperty(HTMLVideoElement.prototype, "srcObject", {
      configurable: true,
      set(stream) {
        if (!stream) return;
        Object.defineProperties(this, {videoWidth:{value:640}, videoHeight:{value:480}});
        requestAnimationFrame(() => this.dispatchEvent(new Event("canplay")));
      },
    });
  });
  await page.route("**/config.json", route => route.fulfill({json:{PREVIEW:true}}));
  await page.goto("/#/login");
  await page.getByRole("button",{name:"Educator",exact:true}).click();
  await page.goto("/#/workspace/students");
  await page.getByRole("button",{name:/Continue assigned mission/}).first().click();
  await expect(page.getByTestId("adventure-map")).toBeVisible();
  await noPageOverflow(page,"Student map");
  const reminder = page.getByRole("dialog",{name:/Pagsasalin araw-araw|Daily translation/i});
  await expect(reminder).toBeVisible();
  await reminder.getByRole("button",{name:/Mamaya|Later/}).click();

  await page.getByRole("button",{name:/^Translator$|^Tagasalin$/}).click();
  const translator = page.getByRole("dialog",{name:/^Translator$|^Tagasalin$/});
  await expect(translator).toBeVisible();
  const input = translator.locator("textarea").first();
  expect(parseFloat(await input.evaluate(element=>getComputedStyle(element).fontSize))).toBeGreaterThanOrEqual(16);
  const cameraName = /Camera & photos|Camera at larawan/;
  const practiceName = /Practice translating|Magsanay magsalin/;
  await expect(translator.getByRole("button",{name:cameraName})).toHaveCount(0);
  await expect(translator.getByRole("button",{name:practiceName})).toHaveCount(0);
  await translator.getByRole("button",{name:/^Close$|^Isara$/}).click();

  const shortcuts = page.getByRole("navigation",{name:/Adventure shortcuts|Mga shortcut sa pakikipagsapalaran/});
  await expect(page.getByRole("navigation",{name:/Mission levels|Mga antas ng misyon/})).toBeInViewport({ratio:1});
  await expect(shortcuts.locator(".quest-dock-row").nth(0).getByRole("button")).toHaveCount(4);
  await expect(shortcuts.locator(".quest-dock-row").nth(1).getByRole("button")).toHaveCount(3);
  const cameraButton = shortcuts.getByRole("button",{name:cameraName});
  await expect(cameraButton).toBeInViewport({ratio:1});
  const dictionaryButton = shortcuts.getByRole("button",{name:/^Dictionary$|^Diksiyonaryo$/});
  await expect(dictionaryButton).toBeInViewport({ratio:1});
  await dictionaryButton.click();
  const dictionary = page.getByRole("dialog",{name:/English–Filipino dictionary|Diksiyonaryong Ingles–Filipino/});
  await dictionary.getByRole("searchbox",{name:/Search dictionary|Maghanap sa diksiyonaryo/}).fill("Pusa");
  await dictionary.getByRole("button",{name:/Find word|Hanapin ang salita/}).click();
  await expect(dictionary.getByText("cat",{exact:true})).toBeVisible();
  await expect(dictionary.getByText("Maliit na hayop na ngumingiyaw.",{exact:true})).toBeVisible();
  await dictionary.getByRole("button",{name:/^Close$|^Isara$/}).click();
  await page.getByRole("button",{name:/^More$|^Iba pa$/}).click();
  const more = page.getByRole("dialog",{name:/^More$|^Iba pa$/});
  const homePicker = page.waitForEvent("filechooser");
  await more.getByRole("button",{name:/Upload photo|Mag-upload ng larawan/}).click();
  await homePicker;
  await page.getByRole("button",{name:/^More$|^Iba pa$/}).click();
  await more.getByRole("button",{name:practiceName}).click();
  const practice = page.getByRole("dialog",{name:practiceName});
  await expect(practice.getByRole("progressbar",{name:/Daily translation progress|Progreso sa pagsasalin ngayong araw/})).toHaveAttribute("max","10");
  await practice.getByRole("button",{name:/Back to map|Bumalik sa mapa/}).click();
  await expect(practice).toHaveCount(0);

  await cameraButton.click();
  const photos = page.getByRole("dialog",{name:cameraName});
  const openCamera = photos.getByRole("button",{name:/Open camera|Buksan ang camera/});
  const upload = photos.getByRole("button",{name:/Upload photo|Mag-upload ng larawan/});
  await expect(openCamera).toBeInViewport({ratio:1});
  await expect(upload).toBeInViewport({ratio:1});
  await expect(photos.getByText(/If the camera doesn’t recognize it|Kapag walang nakilala ang camera/)).toBeVisible();
  await openCamera.click();
  await expect(photos.getByText(/Camera access is off|Naka-block ang camera/)).toBeVisible();
  const retry = photos.getByRole("button",{name:/Retry camera|Subukan ulit/});
  await expect(retry).toBeInViewport({ratio:1});
  await expect(upload).toBeInViewport({ratio:1});
  await retry.click();
  const liveFrame = photos.getByRole("button",{name:/Choose an object in the camera|Pumili ng bagay sa camera/});
  await expect(liveFrame).toBeInViewport();
  await liveFrame.click();
  await expect(photos.getByRole("button",{name:/Scan this object|Suriin ang bagay na ito/})).toBeInViewport({ratio:1});
  await expect(photos.getByRole("button",{name:/Close camera|Isara ang camera/})).toBeInViewport({ratio:1});
  await photos.getByRole("button",{name:/Close camera|Isara ang camera/}).click();
  await expect(openCamera).toBeInViewport({ratio:1});
  const picker = page.waitForEvent("filechooser");
  await upload.click();
  await picker;
  await noPageOverflow(page,"Camera and photos");
  await photos.getByRole("button",{name:/^Close$|^Isara$/}).click();

  await page.getByRole("button",{name:/Start tutorial|Simulan ang tutorial|Revisit tutorial|Balikan ang gabay/}).click();
  await expect(page.locator(".tutorial-workspace")).toBeVisible();
  await expect(page.getByRole("button",{name:/^(Next|Susunod)/})).toBeInViewport({ratio:1});
  await noPageOverflow(page,"Tutorial");
});
