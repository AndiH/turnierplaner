/*
 * Strukturprüfung der Seite: Icons, Klapp-Zustand, Trennung Eingabe/Ausgabe, IDs.
 * Aufruf: node web/tests/page-check.mjs
 */
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "..", "..");
const html = readFileSync(join(root, "web", "index.html"), "utf8");
const app = readFileSync(join(root, "web", "app.js"), "utf8");
const css = readFileSync(join(root, "web", "style.css"), "utf8");

const SHARE_URL = "https://andih.github.io/turnierplaner/";
let failures = 0;

function check(ok, successMessage, errorMessage) {
  if (ok) {
    console.log(`ok   ${successMessage}`);
  } else {
    failures += 1;
    console.log(`FEHLER ${errorMessage}`);
  }
}

// 1) GitHub-Pages-URL als Haupt-Zugangspunkt auf der Seite
check(
  html.includes(`href="${SHARE_URL}"`) && html.includes(`>${SHARE_URL}</a>`),
  `GitHub-Pages-URL steht verlinkt und lesbar auf der Seite (${SHARE_URL})`,
  "Die GitHub-Pages-URL fehlt auf der Seite"
);
check(app.includes(`SHARE_URL = "${SHARE_URL}"`), "Kopieren-Button nutzt dieselbe URL", "Kopieren-Button-URL weicht ab");

// 2) Jeder Button trägt ein Inline-SVG-Icon
const buttons = [...html.matchAll(/<button\b[^>]*>([\s\S]*?)<\/button>/g)];
const buttonsWithoutIcon = buttons.filter((match) => !match[1].includes("<svg"));
check(
  buttons.length > 0 && buttonsWithoutIcon.length === 0,
  `alle ${buttons.length} Buttons haben ein Inline-SVG-Icon`,
  `${buttonsWithoutIcon.length} Button(s) ohne Icon`
);

// 3) Jede Formular-Kategorie (legend) und das YAML-Panel tragen ein Icon
const legends = [...html.matchAll(/<legend\b[^>]*>([\s\S]*?)<\/legend>/g)];
const legendsWithoutIcon = legends.filter((match) => !match[1].includes("<svg"));
check(
  legends.length >= 5 && legendsWithoutIcon.length === 0,
  `alle ${legends.length} Formular-Kategorien haben ein Icon`,
  `${legendsWithoutIcon.length} Kategorie(n) ohne Icon`
);
const yamlSummary = /<summary\b[^>]*>([\s\S]*?)<\/summary>/.exec(html.slice(html.indexOf("yaml-panel")));
check(Boolean(yamlSummary && yamlSummary[1].includes("<svg")), "YAML-Panel-Kopf hat ein Icon", "YAML-Panel-Kopf ohne Icon");

// 4) YAML-Panel ist ein zugeklapptes <details>
const panelTag = /<details\b[^>]*yaml-panel[^>]*>/.exec(html);
check(Boolean(panelTag), "YAML-Panel ist ein <details>-Element", "YAML-Panel fehlt");
check(Boolean(panelTag) && !/\bopen\b/.test(panelTag[0]), "YAML-Panel ist standardmäßig zugeklappt", "YAML-Panel ist offen");
check(css.includes(".yaml-panel[open] .chevron"), "Klapp-Zustand ist gestaltet (Chevron dreht sich)", "CSS für das Klapp-Panel fehlt");

// 5) Die Ausgabe folgt sichtbar nach der YAML-Eingabe: Trennleiste zwischen </form> und #plan
const formEnd = html.indexOf("</form>");
const outputBar = html.indexOf("output-bar");
const planStart = html.indexOf('<main id="plan"');
check(
  formEnd > 0 && outputBar > formEnd && planStart > outputBar,
  "Ausgabe-Leiste trennt Eingaben (form) von der Ausgabe (#plan)",
  "Trennleiste zwischen Eingaben und Ausgabe fehlt"
);
const stepBars = [...html.matchAll(/<div class="([^"]*step-bar[^"]*)"/g)].map((match) => match[1]);
check(
  stepBars.length === 2 && stepBars.every((classes) => classes.split(/\s+/).includes("no-print")),
  "Eingabe- und Ausgabe-Leiste sind vorhanden und als no-print markiert",
  `Schrittleisten fehlen oder werden mitgedruckt: ${JSON.stringify(stepBars)}`
);

// 6) Alle IDs, die app.js anspricht, existieren im HTML
const ids = new Set([...html.matchAll(/\bid="([^"]+)"/g)].map((match) => match[1]));
const used = new Set(
  [...app.matchAll(/(?:getElementById|field)\("([^"]+)"\)/g)].map((match) => match[1])
);
const missing = [...used].filter((id) => !ids.has(id));
check(missing.length === 0, `alle ${used.size} von app.js angesprochenen IDs existieren im HTML`, `fehlende IDs: ${missing.join(", ")}`);

// 7) Erklärungen (Fragezeichen) und Live-Hinweis zur verfügbaren Zeit
const helps = [...html.matchAll(/<span class="help"[^>]*data-tip="([^"]*)"/g)].map((match) => match[1]);
const helpsOhneText = helps.filter((tip) => tip.trim().length < 10);
check(
  helps.length >= 15 && helpsOhneText.length === 0,
  `alle ${helps.length} Fragezeichen haben einen Erklärungstext`,
  `${helpsOhneText.length} Fragezeichen ohne Text (von ${helps.length})`
);
check(
  css.includes(".help::after") && css.includes("content: attr(data-tip)") && css.includes(".help:hover::after"),
  "Tooltip erscheint per CSS bei Hover/Fokus",
  "Tooltip-CSS fehlt"
);
check(
  html.includes("Verfügbare Zeit (Min.)") && !html.includes("Turnierdauer (Min.)"),
  "Label heißt „Verfügbare Zeit (Min.)“",
  "Label wurde nicht umbenannt"
);
check(
  html.includes("Startwert (Seed, optional)") && !html.includes("Variante (seed"),
  "Seed-Feld heißt „Startwert (Seed, optional)“",
  "Seed-Label wurde nicht umbenannt"
);
check(
  html.includes('id="hint-dauer"') && app.includes("function updateDurationHint") && css.includes(".live-hint"),
  "Live-Hinweis zur verfügbaren Zeit ist eingebaut",
  "Live-Hinweis fehlt"
);
check(
  html.includes('class="live-tag"') && css.includes(".live-tag") && !css.includes("live-pulse") && !html.includes(">live<"),
  "Live-Hinweis ist dezent gekennzeichnet (Rahmen + kleines „live berechnet“, ohne Animation)",
  "Live-Kennzeichnung fehlt oder ist noch animiert"
);
check(
  !html.includes("früher") && !html.includes("turnierdauer_minuten"),
  "kein „früher“-Hinweis und alter Schlüssel nirgends mehr",
  "alter Schlüssel oder „früher“ noch vorhanden"
);
const sources = {
  "planer.js": readFileSync(join(root, "web", "planer.js"), "utf8"),
  "app.js": app,
  "index.html": html,
  "config-io.js": readFileSync(join(root, "web", "config-io.js"), "utf8"),
  "config.example.yaml": readFileSync(join(root, "config.example.yaml"), "utf8"),
  "tools/web-to-pdf.mjs": readFileSync(join(root, "tools", "web-to-pdf.mjs"), "utf8"),
  "README.md": readFileSync(join(root, "README.md"), "utf8"),
};
const turnierdauerLeft = Object.entries(sources).filter(([, text]) => text.includes("Turnierdauer")).map(([name]) => name);
check(
  turnierdauerLeft.length === 0,
  "„Turnierdauer“ ist überall durch „verfügbare Zeit“ ersetzt",
  `„Turnierdauer“ noch in: ${turnierdauerLeft.join(", ")}`
);
check(
  sources["planer.js"].includes("Zu wenig Teams, um die verfügbare Zeit voll auszufüllen") &&
    !sources["planer.js"].includes("Zu wenige Teams für die Turnierdauer"),
  "Hinweis bei zu wenigen Teams spricht von „verfügbarer Zeit“",
  "alter Hinweis „Zu wenige Teams für die Turnierdauer“ steckt noch in planer.js"
);
const oldKeyLeft = Object.entries(sources).filter(([, text]) => text.includes("turnierdauer_minuten")).map(([name]) => name);
check(oldKeyLeft.length === 0, "Schlüssel heißt überall verfuegbare_zeit_minuten", `alter Schlüssel noch in: ${oldKeyLeft.join(", ")}`);
check(
  html.includes("zeit.verfuegbare_zeit_minuten") && sources["config.example.yaml"].includes("verfuegbare_zeit_minuten: 140"),
  "Formular und Beispielkonfiguration nutzen den neuen Schlüssel",
  "neuer Schlüssel fehlt im Formular oder in config.example.yaml"
);

check(
  html.includes('id="btn-share"') &&
    html.includes('id="btn-share-label"') &&
    app.includes("function currentShareUrl") &&
    app.includes("function focusPlan") &&
    app.includes("encodeHashConfig"),
  "Teilen-Button (Link mit Turnier) und Sprung zum Spielplan sind eingebaut",
  "Teilen-Button, currentShareUrl oder focusPlan fehlt"
);
check(
  sources["README.md"].includes("Turnier teilen") && sources["README.md"].includes("#cfg="),
  "README beschreibt das Teilen per Link",
  "README erwähnt das Teilen per Link nicht"
);

// 8) Keine veralteten Verweise auf das entfernte Python-Werkzeug
for (const [name, text] of [["index.html", html], ["app.js", app], ["README.md", readFileSync(join(root, "README.md"), "utf8")]]) {
  const stale = ["uv run", "web_to_pdf", "USERNAME", "config_check.mjs"].filter((needle) => text.includes(needle));
  check(stale.length === 0, `${name}: keine veralteten Verweise`, `${name}: veraltet: ${stale.join(", ")}`);
}

if (failures) {
  console.log(`\n${failures} Prüfung(en) fehlgeschlagen.`);
  process.exit(1);
}
console.log("\nSeitenstruktur in Ordnung.");
