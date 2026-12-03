"""Real Chromium acceptance for a built static Academy release (local loopback only)."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import subprocess
import threading
from playwright.sync_api import sync_playwright, expect

ROOT = Path(__file__).resolve().parents[1]


class QuietHandler(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass



def first_practice(page, origin, screenshots=None):
    """Test restoring a failed or successful attempt without resetting course data."""
    page.goto(origin + "/", wait_until="domcontentloaded")
    home = page.get_by_role("button", name="Решить первую задачу", exact=False)
    expect(home).to_be_visible()
    if screenshots:
        page.screenshot(path=screenshots / "01-home.png")

    chapter = page.locator("#dataset").evaluate(
        "(node) => JSON.parse(node.textContent).guides.find(g => g.id === 'linux').chapters[0].id"
    )
    page.evaluate(
        "(id) => localStorage.setItem('academy-site-reading-v1', JSON.stringify({seen:[id],last:null}))",
        chapter,
    )
    home.click()
    expect(page).to_have_url(origin + "/#practice")
    expect(page.locator("#terminal-title")).to_be_focused()
    expect(page.locator("#academy-learn-layout")).to_be_hidden()
    terminal_input = page.locator("#terminal-input")
    result = page.locator("#terminal-result")
    next_step = page.locator("#terminal-theory")

    def enter(command, *, via_button=False):
        terminal_input.fill(command)
        if via_button:
            page.locator("#terminal-run").click()
        else:
            terminal_input.press("Enter")
        expect(terminal_input).to_be_focused()

    enter("chmod 640 /etc/academy-demo/app.conf", via_button=True)
    enter("systemctl restart academy-demo")
    page.locator("#terminal-check").click()
    expect(next_step).to_be_hidden()
    expect(result).to_have_text("Пока не зачтено. Не выполнено: HTTP-проверка.")
    expect(page.locator("#terminal-criteria-count")).to_contain_text("2 / 3")
    assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth")
    if screenshots:
        result.scroll_into_view_if_needed()
        page.locator(".terminal-screen").screenshot(path=screenshots / "02-not-passed.png")

    page.reload(wait_until="domcontentloaded")
    expect(result).to_have_text("Пока не зачтено. Не выполнено: HTTP-проверка.")
    expect(page.locator("#terminal-criteria-count")).to_contain_text("2 / 3")
    enter("curl http://localhost:8080/health", via_button=True)
    page.locator("#terminal-check").click()
    expect(result).to_contain_text("Зачтено")
    expect(page.locator("#terminal-criteria-count")).to_contain_text("3 / 3")
    expect(next_step).to_be_visible()
    if screenshots:
        next_step.scroll_into_view_if_needed()
        page.locator(".terminal-screen").screenshot(path=screenshots / "03-passed.png")

    page.reload(wait_until="domcontentloaded")
    expect(result).to_contain_text("Зачтено")
    next_step.click()
    expect(page.locator("#lesson h2")).to_contain_text("Linux")
    page.locator("#mode-practice").click()
    page.locator("#terminal-reset").click()
    expect(page.locator("#terminal-criteria-count")).to_contain_text("0 / 3")
    expect(next_step).to_be_hidden()
    page.reload(wait_until="domcontentloaded")
    expect(result).to_have_text("")
    expect(page.locator("#terminal-criteria-count")).to_contain_text("0 / 3")
    assert page.evaluate("JSON.parse(localStorage.getItem('academy-site-reading-v1')).seen") == [chapter]
    assert page.evaluate("localStorage.getItem('academy-site-terminal-permissions-v1')") is None
    assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth")


def main():
    sha = subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=ROOT, text=True).strip()
    directory = ROOT / "site-dist" / sha
    manifest = json.loads((directory / "manifest.json").read_text(encoding="utf-8"))
    assert manifest["commit"] == sha
    course = json.loads((ROOT / "learning/course.json").read_text(encoding="utf-8"))
    linux = next(t for m in course["modules"] for t in m["topics"] if t["id"] == "linux")
    n = manifest["counts"]["chapters"]
    errors = []
    with ThreadingHTTPServer(("127.0.0.1", 0), partial(QuietHandler, directory=str(directory))) as server:
        origin = f"http://127.0.0.1:{server.server_port}"
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            with sync_playwright() as playwright:
                browser = playwright.chromium.launch()
                try:
                    context = browser.new_context(viewport={"width": 1280, "height": 900})
                    page = context.new_page()
                    page.on("pageerror", lambda error: errors.append(str(error)))
                    # A static course should not send any network request outside its local origin.
                    external = []
                    def route_request(route):
                        if route.request.url.startswith(origin + "/"):
                            route.continue_()
                        else:
                            external.append(route.request.url)
                            route.abort()
                    context.route("**/*", route_request)
                    page.goto(origin + "/", wait_until="domcontentloaded")
                    expect(page.locator("#academy-home")).to_be_visible()
                    expect(page.locator("#home-topics .home-topic")).to_have_count(20)
                    page.locator("#home-topic-search").fill("Docker")
                    expect(page.locator("#home-topics .home-topic")).to_have_count(1)
                    page.locator("#home-topic-search").fill("no-match-123")
                    expect(page.locator("#home-topics .home-topic")).to_have_count(0)
                    page.locator("#home-topic-search").fill("")
                    expect(page.locator("#home-topics .home-topic")).to_have_count(20)
                    expect(page.locator("#academy-learn-layout")).to_be_hidden()
                    expect(page.locator("#practice-first")).to_be_hidden()
                    page.locator("#home-quick").click()
                    expect(page.locator("#terminal-lab")).to_be_visible()
                    page.locator("#terminal-check").click()
                    expect(page.locator("#terminal-result")).to_contain_text("Пока не зачтено")
                    for command in ("ls -l /etc/academy-demo/app.conf", "chmod 644 /etc/academy-demo/app.conf", "systemctl restart academy-demo", "curl http://localhost:8080/health"):
                        page.locator("#terminal-input").fill(command)
                        page.locator("#terminal-input").press("Enter")
                    page.locator("#terminal-check").click()
                    expect(page.locator("#terminal-result")).to_contain_text("Пока не зачтено")
                    for command in ("chmod 640 /etc/academy-demo/app.conf", "systemctl restart academy-demo", "curl http://localhost:8080/health"):
                        page.locator("#terminal-input").fill(command)
                        page.locator("#terminal-run").click()
                    page.locator("#terminal-check").click()
                    expect(page.locator("#terminal-result")).to_contain_text("Зачтено")
                    expect(page.locator("#terminal-criteria-count")).to_contain_text("3 / 3")
                    expect(page.locator("#practice-title")).to_contain_text("дежурстве")
                    expect(page.locator("#practice-score")).to_contain_text("0 / 3")
                    expect(page.locator("#practice-choice-1")).to_be_disabled()
                    page.locator("#practice-command-2").click()
                    expect(page.locator("#practice-choice-1")).to_be_disabled()
                    page.locator("#practice-command-0").click()
                    expect(page.locator("#practice-choice-1")).to_be_disabled()
                    page.locator("#practice-command-1").click()
                    expect(page.locator("#practice-choice-1")).to_be_enabled()
                    page.locator("#practice-choice-0").click()
                    expect(page.locator(".practice-result")).to_contain_text("Пока не сходится")
                    page.locator("#practice-choice-1").click()
                    expect(page.locator("#practice-score")).to_contain_text("1 / 3")
                    expect(page.locator(".practice-result")).to_contain_text("Инженерное решение обосновано")
                    page.locator("#mode-learn").click()
                    expect(page.locator("#terminal-lab")).to_be_hidden()
                    expect(page.locator("#course-count")).to_have_text(f"0 / {n}")
                    expect(page.locator("#course-content h2")).to_contain_text("Linux")
                    expect(page.locator(".site-navigation a[aria-current=page]")).to_have_text("Курс")
                    expect(page.locator(".course-stagebar button")).to_have_count(4)
                    expect(page.locator(".course-stagebar [aria-current=step]")).to_have_text("Введение")
                    expect(page.locator("#course-percent")).to_have_text("0%")
                    expect(page.locator(".course-week-meter")).to_have_count(10)
                    page.locator(".site-tools summary").click()
                    expect(page.locator("#site-export")).to_be_visible()
                    expect(page.locator("#site-import")).to_be_visible()
                    page.locator(".site-tools summary").click()
                    expect(page.locator("#site-export")).to_be_hidden()
                    page.locator("#course-focus").click()
                    expect(page.locator("#course-route")).to_be_hidden()
                    expect(page.locator("#course-focus")).to_have_attribute("aria-pressed", "true")
                    page.reload(wait_until="domcontentloaded")
                    expect(page.locator("#course-route")).to_be_hidden()
                    page.keyboard.press("Control+k")
                    expect(page.locator("#course-route")).to_be_visible()
                    expect(page.locator("#course-search")).to_be_focused()
                    page.locator("#course-search").fill("Docker")
                    expect(page.locator("#course-search-results button").first).to_be_visible()
                    page.locator("#course-search").press("Escape")
                    expect(page.locator("#course-search")).to_have_value("")
                    expect(page.locator("#course-search-results button")).to_have_count(0)
                    page.locator("#course-focus").click()
                    page.locator("#course-focus").click()
                    expect(page.locator("#course-route")).to_be_visible()

                    page.locator("#course-search").fill("DOCKER")
                    expect(page.locator("#course-search-results button").first).to_be_visible()
                    page.locator("#course-search-results button").first.click()
                    expect(page.locator("#course-current-title")).to_contain_text("Docker")
                    expect(page.locator("#course-search")).to_have_value("")
                    page.locator("#course-search").fill("Linux")
                    page.locator("#course-search-results button").first.click()
                    expect(page.locator("#course-content h2")).to_contain_text("Linux")
                    page.locator("#course-nav").get_by_role("button", name="Следующий шаг →", exact=True).click()
                    chapter = page.locator("#course-content h2").inner_text()
                    page.locator("#course-content").get_by_role("button", name="Следующая часть →", exact=True).click()
                    expect(page.locator("#course-part-status")).to_contain_text("сохранена")
                    lesson_link = page.url
                    assert lesson_link.endswith("&part=1")
                    page.reload(wait_until="domcontentloaded")
                    expect(page.locator(".course-tabs button[aria-pressed=true]")).to_contain_text("Production")
                    page.locator("#course-bookmark").click()
                    expect(page.locator("#course-bookmarks-count")).to_have_text("1")
                    page.reload(wait_until="domcontentloaded")
                    expect(page.locator("#course-bookmark")).to_have_attribute("aria-pressed", "true")
                    page.locator("#course-bookmark").click()
                    expect(page.locator("#course-bookmarks-count")).to_have_text("0")
                    page.locator("#course-content").get_by_role("button", name="Следующая часть →", exact=True).click()
                    assert page.url.endswith("&part=2")
                    page.goto(lesson_link, wait_until="domcontentloaded")
                    expect(page.locator(".course-tabs button[aria-pressed=true]")).to_contain_text("Production")
                    page.locator("#course-content").get_by_role("button", name="Следующая часть →", exact=True).click()
                    page.get_by_role("button", name="Отметить ознакомление и продолжить →", exact=True).click()
                    expect(page.locator("#course-count")).to_have_text(f"1 / {n}")
                    next_chapter = page.locator("#course-content h2").inner_text()
                    assert next_chapter != chapter
                    page.reload(wait_until="domcontentloaded")
                    expect(page.locator("#course-content h2")).to_have_text(next_chapter)
                    expect(page.locator("#course-count")).to_have_text(f"1 / {n}")
                    page.locator("#course-weeks").get_by_role("button", name="Самопроверка", exact=True).click()
                    next_button = page.get_by_role("button", name="К практике →", exact=True)
                    expect(next_button).to_be_disabled()
                    scenario = linux["scenario"]
                    wrong = next(i for i in range(len(scenario["choices"])) if i != scenario["correct"])
                    page.get_by_role("button", name=scenario["choices"][wrong], exact=True).click()
                    expect(next_button).to_be_disabled()
                    page.get_by_role("button", name=scenario["choices"][scenario["correct"]], exact=True).click()
                    expect(next_button).to_be_enabled()
                    next_button.click()
                    expect(page.locator("#course-content")).to_contain_text("Основная лаборатория")
                    page.locator(".site-navigation").get_by_role("link", name="Библиотека и стенды", exact=True).click()
                    expect(page).to_have_url(origin + "/library.html")
                    page.locator(".site-navigation").get_by_role("link", name="Собеседования", exact=True).click()
                    expect(page).to_have_url(origin + "/interview.html")
                    expect(page.locator("#main textarea")).to_be_visible()
                    page.locator(".site-navigation").get_by_role("link", name="Архитектура", exact=True).click()
                    expect(page.locator("#counts")).to_be_visible()
                    page.locator(".site-navigation").get_by_role("link", name="Курс", exact=True).click()
                    expect(page.locator("#course-count")).to_have_text(f"1 / {n}")
                    page.locator("#site-theme").click()
                    expect(page.locator("html")).to_have_attribute("data-theme", "light")
                    page.reload(wait_until="domcontentloaded")
                    expect(page.locator("html")).to_have_attribute("data-theme", "light")
                    page.set_viewport_size({"width": 390, "height": 844})
                    page.locator("#mode-practice").click()
                    expect(page.locator("#terminal-lab")).to_be_visible()
                    assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth"), "Practice mobile overflow"
                    page.locator("#mode-learn").click()
                    assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth"), "Horizontal overflow on mobile"
                    # Exercise all four pages at desktop, tablet and phone widths in both themes.
                    for theme in ("dark", "light"):
                        page.evaluate("(theme) => localStorage.setItem('academy-site-theme-v1', theme)", theme)
                        for width in (390, 768, 1280):
                            page.set_viewport_size({"width": width, "height": 900})
                            for route in ("index.html", "library.html", "interview.html", "architecture.html"):
                                page.goto(origin + "/" + route, wait_until="domcontentloaded")
                                expect(page.locator("html")).to_have_attribute("data-theme", theme)
                                assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth"), (route, theme, width)
                    page.emulate_media(reduced_motion="reduce")
                    page.goto(origin + "/index.html", wait_until="domcontentloaded")
                    page.locator("#mode-learn").click()
                    assert page.locator("#course-content > h2").evaluate("(node) => getComputedStyle(node).animationName") == "none"
                    assert not errors, errors
                    assert not external, external
                    context.close()
                    screenshot_dir = os.environ.get("ACADEMY_E2E_SCREENSHOTS")
                    screenshots = Path(screenshot_dir) if screenshot_dir else None
                    if screenshots:
                        screenshots.mkdir(parents=True, exist_ok=True)
                    for width, height in ((1280, 900), (390, 844)):
                        with browser.new_context(
                            viewport={"width": width, "height": height},
                            is_mobile=(width == 390),
                            has_touch=(width == 390),
                        ) as fresh:
                            fresh.route("**/*", route_request)
                            first = fresh.new_page()
                            first.on("pageerror", lambda error: errors.append(str(error)))
                            first_practice(first, origin, screenshots if width == 390 else None)
                    assert not errors, errors
                    assert not external, external
                finally:
                    browser.close()
        finally:
            server.shutdown()
            thread.join(timeout=5)
    print("Static Academy Chromium acceptance: PASS")


if __name__ == "__main__":
    main()
