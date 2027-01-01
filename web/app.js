/*
 * Formular, Darstellung und Druck der Website.
 * Rechnet mit planer.js (Portierung der Python-Planung) und liest/schreibt
 * Konfigurationen über config-io.js.
 */
(function () {
  "use strict";

  const STORAGE_KEY = "turnierplaner-web-v1";
  const plan = document.getElementById("plan");
  const form = document.getElementById("form");
  const message = document.getElementById("message");

  /* ---------------------------------------------------------------- Helfer */
  function field(id) {
    return document.getElementById(id);
  }

  function value(id) {
    return field(id).value.trim();
  }

  function number(id) {
    const raw = value(id);
    return raw === "" ? NaN : Number(raw);
  }

  function checked(id) {
    return field(id).checked;
  }

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  }

  function td(text, className) {
    const cell = el("td", className, text);
    return cell;
  }

  function showMessage(text, kind) {
    message.textContent = text;
    message.className = "message no-print " + (kind || "ok");
    message.hidden = !text;
  }

  function formatDate(raw) {
    const text = String(raw || "").trim();
    let match = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(text);
    if (match) {
      return (
        String(Number(match[3])).padStart(2, "0") +
        "." +
        String(Number(match[2])).padStart(2, "0") +
        "." +
        match[1]
      );
    }
    match = /^(\d{1,2})\.(\d{1,2})\.(\d{2,4})$/.exec(text);
    if (match) {
      const year = match[3].length === 2 ? "20" + match[3] : match[3];
      return (
        String(Number(match[1])).padStart(2, "0") +
        "." +
        String(Number(match[2])).padStart(2, "0") +
        "." +
        year
      );
    }
    return text;
  }

  /* --------------------------------------------------------------- Eingabe */
  function readForm() {
    return {
      title: value("f-titel") || "Handballturnier",
      date: value("f-datum"),
      startTime: value("f-startzeit") || "10:00",
      location: value("f-ort"),
      teamNames: TurnierConfig.parseTeamList(value("f-teams")),
      fields: number("f-felder"),
      gameDurationMinutes: number("f-spieldauer"),
      breakMinutes: number("f-pause"),
      totalDurationMinutes: number("f-turnierdauer"),
      sameClubAllowed: checked("f-verein"),
      minBreaksPerTeam: number("f-minpausen"),
      maxBreaksInARow: number("f-maxfolge"),
      seed: value("f-seed"),
      showResults: checked("f-ergebnisse"),
      notes: TurnierConfig.parseTeamList(value("f-hinweise")),
    };
  }

  function writeForm(config) {
    field("f-titel").value = config.title || "";
    field("f-datum").value = config.date || "";
    field("f-startzeit").value = config.startTime || "10:00";
    field("f-ort").value = config.location || "";
    if (config.teamNames && config.teamNames.length) {
      field("f-teams").value = config.teamNames.join("\n");
    }
    if (Number.isFinite(config.fields)) field("f-felder").value = config.fields;
    if (Number.isFinite(config.gameDurationMinutes)) field("f-spieldauer").value = config.gameDurationMinutes;
    if (Number.isFinite(config.breakMinutes)) field("f-pause").value = config.breakMinutes;
    if (Number.isFinite(config.totalDurationMinutes)) field("f-turnierdauer").value = config.totalDurationMinutes;
    field("f-verein").checked = config.sameClubAllowed === true;
    if (Number.isFinite(config.minBreaksPerTeam)) field("f-minpausen").value = config.minBreaksPerTeam;
    if (Number.isFinite(config.maxBreaksInARow)) field("f-maxfolge").value = config.maxBreaksInARow;
    field("f-seed").value = config.seed === null || config.seed === undefined ? "" : String(config.seed);
    field("f-ergebnisse").checked = config.showResults !== false;
    field("f-hinweise").value = (config.notes || []).join("\n");
  }

  function startMinutes(text) {
    const match = /^(\d{1,2}):(\d{2})$/.exec(String(text).trim());
    if (!match) return null;
    const hours = Number(match[1]);
    const minutes = Number(match[2]);
    if (hours > 23 || minutes > 59) return null;
    return hours * 60 + minutes;
  }

  function validate(config) {
    if (!config.teamNames.length) {
      return "Bitte mindestens zwei Mannschaften eintragen (eine pro Zeile).";
    }
    if (config.teamNames.length < 2) {
      return "Es werden mindestens 2 Mannschaften benötigt.";
    }
    const duplicates = config.teamNames.filter(function (name, index) {
      return config.teamNames.indexOf(name) !== index;
    });
    if (duplicates.length) {
      return "Mannschaft doppelt aufgeführt: " + duplicates[0];
    }
    if (!Number.isFinite(config.fields) || config.fields < 1) return "felder muss mindestens 1 sein";
    if (!Number.isFinite(config.gameDurationMinutes) || config.gameDurationMinutes <= 0) {
      return "spieldauer_minuten muss > 0 sein";
    }
    if (!Number.isFinite(config.breakMinutes) || config.breakMinutes < 0) {
      return "pause_minuten darf nicht negativ sein";
    }
    if (!Number.isFinite(config.totalDurationMinutes) || config.totalDurationMinutes <= 0) {
      return "verfuegbare_zeit_minuten muss > 0 sein";
    }
    if (!Number.isFinite(config.minBreaksPerTeam) || config.minBreaksPerTeam < 0) {
      return "min_pausen_pro_team darf nicht negativ sein";
    }
    if (!Number.isFinite(config.maxBreaksInARow) || config.maxBreaksInARow < 0) {
      return "max_pausen_in_folge darf nicht negativ sein";
    }
    if (config.gameDurationMinutes + config.breakMinutes > config.totalDurationMinutes) {
      return (
        "Spieldauer + Pause ist länger als die verfügbare Zeit (" +
        config.gameDurationMinutes +
        "+" +
        config.breakMinutes +
        " > " +
        config.totalDurationMinutes +
        ")"
      );
    }
    if (startMinutes(config.startTime) === null) {
      return "Beginn nicht lesbar (erwartet HH:MM)";
    }
    return null;
  }

  /* ------------------------------------------------------------ Darstellung */
  function buildSchedule(config) {
    const settings = {
      gameDurationMinutes: config.gameDurationMinutes,
      breakMinutes: config.breakMinutes,
      totalDurationMinutes: config.totalDurationMinutes,
      fields: config.fields,
      sameClubAllowed: config.sameClubAllowed,
      minBreaksPerTeam: config.minBreaksPerTeam,
      maxBreaksInARow: config.maxBreaksInARow,
      seed: config.seed === "" ? null : Number(config.seed),
    };
    const teams = TurnierPlaner.buildTeams(config.teamNames);
    return TurnierPlaner.createSchedule(teams, settings, startMinutes(config.startTime));
  }

  function sheet(title) {
    const section = el("section", "sheet");
    if (title) section.appendChild(el("h2", null, title));
    return section;
  }

  function renderCover(config, schedule) {
    const section = el("section", "sheet");
    section.appendChild(el("h1", "cover-title", config.title));
    const subtitle = formatDate(config.date) + " · Beginn " + config.startTime;
    section.appendChild(el("p", "cover-sub", subtitle + (config.location ? " · " + config.location : "")));
    section.appendChild(
      el(
        "p",
        "cover-meta",
        schedule.gameDuration +
          " Min. pro Spiel · " +
          schedule.breakDuration +
          " Min. Pause · " +
          schedule.fields +
          " Feld(er) · verfügbare Zeit " +
          schedule.totalDuration +
          " Min."
      )
    );
    return section;
  }

  function renderSpielplan(section, config, schedule) {
    const table = el("table");
    const head = el("thead");
    const headRow = el("tr");
    headRow.appendChild(el("th", "num", "Spiel"));
    headRow.appendChild(el("th", "num", "Zeit"));
    for (let index = 1; index <= schedule.fields; index += 1) {
      headRow.appendChild(el("th", null, "Feld " + index));
      if (config.showResults) headRow.appendChild(el("th", "num", "Ergebnis"));
    }
    head.appendChild(headRow);
    table.appendChild(head);

    const body = el("tbody");
    schedule.activeSlots.forEach(function (slot) {
      const row = el("tr");
      row.appendChild(td(slot.number, "num"));
      row.appendChild(td(schedule.label(slot), "num"));
      const byField = {};
      slot.games.forEach(function (game) {
        byField[game.fieldNo] = game;
      });
      for (let index = 1; index <= schedule.fields; index += 1) {
        const game = byField[index];
        const cell = td(game ? schedule.pairing(game) : slot.games.length ? "–" : "Pause (kein Spiel)");
        cell.classList.add("pairing");
        if (!game) cell.classList.add("empty");
        row.appendChild(cell);
        if (config.showResults) row.appendChild(td(":", "num"));
      }
      body.appendChild(row);
    });
    table.appendChild(body);
    section.appendChild(table);
  }

  function renderTeams(section, config, schedule) {
    const columns = el("div", "team-columns");
    const sorted = schedule.teamStats.slice().sort(function (a, b) {
      const left = [a.team.club, a.team.name];
      const right = [b.team.club, b.team.name];
      if (left[0] !== right[0]) return left[0] < right[0] ? -1 : 1;
      if (left[1] !== right[1]) return left[1] < right[1] ? -1 : 1;
      return 0;
    });

    sorted.forEach(function (stats) {
      const card = el("article", "team-card");
      const heading = el("h3");
      heading.appendChild(el("span", null, stats.team.name));
      heading.appendChild(el("span", "club", " (" + stats.team.club + ")"));
      card.appendChild(heading);

      const table = el("table");
      const headRow = el("tr");
      headRow.appendChild(el("th", "num", "Spiel"));
      headRow.appendChild(el("th", "num", "Zeit"));
      headRow.appendChild(el("th", "num", "Feld"));
      headRow.appendChild(el("th", null, "Gegner"));
      if (config.showResults) headRow.appendChild(el("th", "num", "Erg."));
      table.appendChild(el("thead").appendChild(headRow).parentNode);

      const body = el("tbody");
      schedule.activeSlots.forEach(function (slot) {
        const game = slot.games.filter(function (candidate) {
          return candidate.teamA.name === stats.team.name || candidate.teamB.name === stats.team.name;
        })[0];
        const row = el("tr");
        if (game) {
          const opponent = game.teamA.name === stats.team.name ? game.teamB : game.teamA;
          row.appendChild(td(game.number, "num"));
          row.appendChild(td(schedule.label(slot), "num"));
          row.appendChild(td(game.fieldNo, "num"));
          row.appendChild(td(opponent.name));
        } else {
          row.classList.add("pause-row");
          row.appendChild(td("–", "num"));
          row.appendChild(td(schedule.label(slot), "num"));
          row.appendChild(td("–", "num"));
          row.appendChild(td("PAUSE"));
        }
        if (config.showResults) row.appendChild(td(":", "num"));
        body.appendChild(row);
      });
      table.appendChild(body);
      card.appendChild(table);
      card.appendChild(
        el(
          "p",
          "summary-row",
          stats.played +
            " Spiel(e), " +
            stats.breaks +
            " Pause(n), längste Pausenserie: " +
            stats.longestBreakRun
        )
      );
      columns.appendChild(card);
    });

    section.appendChild(columns);
  }

  function renderFields(section, config, schedule) {
    schedule.perField().forEach(function (entry) {
      const heading = el("h3", null, "Feld " + entry.fieldNo);
      section.appendChild(heading);
      const table = el("table");
      const headRow = el("tr");
      headRow.appendChild(el("th", "num", "Spiel"));
      headRow.appendChild(el("th", "num", "Zeit"));
      headRow.appendChild(el("th", null, "Paarung"));
      if (config.showResults) headRow.appendChild(el("th", "num", "Ergebnis"));
      table.appendChild(el("thead").appendChild(headRow).parentNode);
      const body = el("tbody");
      entry.games.forEach(function (game) {
        const row = el("tr");
        row.appendChild(td(game.number, "num"));
        row.appendChild(td(schedule.label(schedule.slots[game.slot - 1]), "num"));
        row.appendChild(td(schedule.pairing(game), "pairing"));
        if (config.showResults) row.appendChild(td(":", "num"));
        body.appendChild(row);
      });
      table.appendChild(body);
      section.appendChild(table);
      section.appendChild(el("p", null, ""));
    });
  }

  function renderSummary(section, config, schedule) {
    const facts = el("ul", "stats-list");
    [
      ["Mannschaften", schedule.teams.length],
      ["Mögliche Paarungen", schedule.pairingsTotal],
      ["Spiele im Plan", schedule.games.length],
      ["Zeitfenster (geplant)", schedule.plannedSlots],
      ["Zeitfenster belegt", schedule.usedSlots],
      ["Plätze gesamt", schedule.capacity],
      [
        "Turnierende",
        schedule.lastEnd === null ? "–" : TurnierPlaner.formatMinutes(schedule.lastEnd),
      ],
      ["Längste Pausenserie", schedule.maxBreakStreak],
    ].forEach(function (entry) {
      const item = el("li");
      item.appendChild(el("strong", null, entry[0] + ": "));
      item.appendChild(document.createTextNode(String(entry[1])));
      facts.appendChild(item);
    });
    section.appendChild(el("h3", null, "Eckdaten"));
    section.appendChild(facts);

    section.appendChild(el("h3", null, "Spiele und Pausen je Mannschaft"));
    const table = el("table");
    const headRow = el("tr");
    ["Mannschaft", "Verein", "Spiele", "Pausen", "längste Serie", "Gegner"].forEach(function (label) {
      headRow.appendChild(el("th", label === "Mannschaft" || label === "Verein" || label === "Gegner" ? null : "num", label));
    });
    table.appendChild(el("thead").appendChild(headRow).parentNode);
    const body = el("tbody");
    schedule.teamStats
      .slice()
      .sort(function (a, b) {
        return b.played - a.played || (a.team.name < b.team.name ? -1 : 1);
      })
      .forEach(function (stats) {
        const row = el("tr");
        row.appendChild(td(stats.team.name));
        row.appendChild(td(stats.team.club));
        row.appendChild(td(stats.played, "num"));
        row.appendChild(td(stats.breaks, "num"));
        row.appendChild(td(stats.longestBreakRun, "num"));
        const opponents = stats.games.map(function (game) {
          return game.teamA.name === stats.team.name ? game.teamB.name : game.teamA.name;
        });
        row.appendChild(td(opponents.join(", ")));
        body.appendChild(row);
      });
    table.appendChild(body);
    section.appendChild(table);

    if (config.notes.length || schedule.notes.length || schedule.warnings.length || schedule.unscheduledPairs.length) {
      section.appendChild(el("h3", null, "Hinweise"));
      const list = el("ul", "stats-list");
      config.notes.forEach(function (note) {
        list.appendChild(el("li", null, note));
      });
      schedule.notes.forEach(function (note) {
        list.appendChild(el("li", null, note));
      });
      schedule.warnings.forEach(function (warning) {
        list.appendChild(el("li", "warning", "ACHTUNG: " + warning));
      });
      schedule.unscheduledPairs.forEach(function (pair) {
        list.appendChild(el("li", null, "Nicht eingeplant: " + pair[0] + " – " + pair[1]));
      });
      section.appendChild(list);
    }

    if (schedule.unscheduledPairs.length) {
      section.appendChild(el("h3", null, "Nicht eingeplante Paarungen"));
      const list = el("ul", "stats-list");
      schedule.unscheduledPairs.forEach(function (pair) {
        list.appendChild(el("li", null, pair[0] + " – " + pair[1]));
      });
      section.appendChild(list);
    }
  }

  function render(config, schedule) {
    plan.textContent = "";
    const cover = renderCover(config, schedule);
    cover.appendChild(el("h2", null, "Spielplan"));
    renderSpielplan(cover, config, schedule);
    plan.appendChild(cover);

    const teams = sheet("Übersicht je Mannschaft (Spiele und Pausen)");
    renderTeams(teams, config, schedule);
    plan.appendChild(teams);

    const fields = sheet("Übersicht je Feld");
    renderFields(fields, config, schedule);
    plan.appendChild(fields);

    const summary = sheet("Hinweise");
    renderSummary(summary, config, schedule);
    plan.appendChild(summary);
  }

  /* ------------------------------------------------------ Live-Hinweis Zeit */
  function updateDurationHint() {
    const node = document.getElementById("hint-dauer");
    const textNode = document.getElementById("hint-dauer-text");
    if (!node || !textNode) return;
    const game = number("f-spieldauer");
    const pause = number("f-pause");
    const total = number("f-turnierdauer");
    const fields = number("f-felder");
    if (
      !Number.isFinite(game) || game <= 0 ||
      !Number.isFinite(pause) || pause < 0 ||
      !Number.isFinite(total) || total <= 0 ||
      !Number.isFinite(fields) || fields < 1
    ) {
      textNode.textContent = "Bitte Spieldauer, Pause, verfügbare Zeit und Felder ausfüllen.";
      node.className = "live-hint warn";
      return;
    }
    const slot = game + pause;
    const slots = Math.max(1, Math.floor((total + pause) / slot));
    const capacity = slots * fields;
    let text = slots + " Zeitfenster · " + capacity + (capacity === 1 ? " Spielplatz" : " Spielplätze");
    let warn = false;
    const names = TurnierConfig.parseTeamList(value("f-teams"));
    if (names.length < 2) {
      text += " · für Paarungen fehlen Mannschaften";
    } else {
      const teams = TurnierPlaner.buildTeams(names);
      const pairs = TurnierPlaner.allowedPairs(teams, checked("f-verein")).length;
      if (pairs === 0) {
        text += " · keine erlaubte Paarung (Vereinsregel)";
        warn = true;
      } else {
        const games = Math.min(capacity, pairs);
        text += " · " + pairs + " erlaubte Paarungen → " + games + " Spiele";
        if (games < pairs) {
          const missing = pairs - games;
          text += " (" + missing + (missing === 1 ? " Paarung passt" : " Paarungen passen") + " nicht)";
          warn = true;
        } else {
          text += " (alle Paarungen passen)";
        }
        const start = startMinutes(value("f-startzeit") || "10:00");
        if (start !== null && games > 0) {
          const usedSlots = Math.min(slots, Math.ceil(games / fields));
          text += " · Ende " + TurnierPlaner.formatMinutes(start + usedSlots * slot - pause) + " Uhr";
        }
      }
    }
    textNode.textContent = text;
    node.className = warn ? "live-hint warn" : "live-hint";
  }

  /* ------------------------------------------------------------- Ablauf */
  function generate(options) {
    updateDurationHint();
    const config = readForm();
    const problem = validate(config);
    if (problem) {
      showMessage(problem, "error");
      return null;
    }
    let schedule;
    try {
      schedule = buildSchedule(config);
    } catch (error) {
      showMessage(String(error.message || error), "error");
      return null;
    }
    render(config, schedule);
    if (!options || !options.quiet) {
      showMessage(
        schedule.games.length +
          " Spiele in " +
          schedule.usedSlots +
          " Zeitfenstern · Ende " +
          (schedule.lastEnd === null ? "–" : TurnierPlaner.formatMinutes(schedule.lastEnd)) +
          " Uhr · längste Pausenserie " +
          schedule.maxBreakStreak,
        "ok"
      );
    }
    return schedule;
  }

  function saveForm() {
    const state = {};
    ["f-titel", "f-datum", "f-startzeit", "f-ort", "f-teams", "f-felder", "f-spieldauer",
      "f-pause", "f-turnierdauer", "f-minpausen", "f-maxfolge", "f-seed", "f-hinweise", "f-yaml"]
      .forEach(function (id) {
        state[id] = field(id).value;
      });
    state["f-verein"] = field("f-verein").checked;
    state["f-ergebnisse"] = field("f-ergebnisse").checked;
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (error) {
      /* Speichern ist optional (z. B. im privaten Modus nicht möglich) */
    }
  }

  function restoreForm() {
    let state = null;
    try {
      state = JSON.parse(window.localStorage.getItem(STORAGE_KEY) || "null");
    } catch (error) {
      state = null;
    }
    if (!state) return;
    Object.keys(state).forEach(function (id) {
      const node = field(id);
      if (!node) return;
      if (node.type === "checkbox") node.checked = state[id];
      else node.value = state[id];
    });
  }

  function applyYaml() {
    const text = field("f-yaml").value;
    if (!text.trim()) {
      showMessage("Bitte zuerst YAML oder eine Mannschaftsliste einfügen.", "error");
      return;
    }
    const looksLikeConfig = /(^|\n)\s*(turnier|teams|zeit|regeln|felder|ergebnisse)\s*:/.test(text);
    if (looksLikeConfig) {
      const config = TurnierConfig.parseConfigYaml(text);
      writeForm(config);
      if (!config.teamNames.length) {
        showMessage(
          "Konfiguration übernommen, aber keine Mannschaften gefunden – bitte unter teams: liste: eintragen.",
          "error"
        );
      }
      generate();
      return;
    }
    const names = TurnierConfig.parseTeamList(text);
    if (names.length < 2) {
      showMessage("Keine Mannschaften erkannt (mindestens 2 nötig, eine pro Zeile).", "error");
      return;
    }
    field("f-teams").value = names.join("\n");
    generate();
  }

  function exportYaml() {
    const text = TurnierConfig.toConfigYaml(readForm());
    field("f-yaml").value = text;
    showMessage("YAML erzeugt – kann als Datei gespeichert und hier jederzeit wieder eingefügt werden.", "ok");
    field("f-yaml").focus();
    field("f-yaml").select();
  }

  /** Einstellungen aus dem Link lesen: index.html#cfg=<base64url(YAML)>. */
  function applyHashConfig() {
    const match = /(?:^|[#&])cfg=([^&]+)/.exec(window.location.hash || "");
    if (!match) return false;
    try {
      writeForm(TurnierConfig.parseConfigYaml(TurnierConfig.decodeHashConfig(match[1])));
      return true;
    } catch (error) {
      showMessage("Einstellungen aus dem Link konnten nicht gelesen werden.", "error");
      return false;
    }
  }

  /** Beim Öffnen eines Links direkt zur Ausgabe springen. */
  function focusPlan() {
    const bar = document.getElementById("output-head");
    if (!bar) return;
    if (!bar.hasAttribute("tabindex")) bar.setAttribute("tabindex", "-1");
    bar.scrollIntoView({ block: "start" });
    bar.focus({ preventScroll: true });
  }

  /** Link auf dieses Turnier: YAML der aktuellen Eingaben base64url-kodiert im Fragment. */
  function currentShareUrl() {
    const yaml = TurnierConfig.toConfigYaml(readForm());
    const base =
      window.location.protocol === "http:" || window.location.protocol === "https:"
        ? window.location.origin + window.location.pathname
        : SHARE_URL;
    return base + "#cfg=" + TurnierConfig.encodeHashConfig(yaml);
  }

  /* --------------------------------------------------------------- Start */
  form.addEventListener("submit", function (event) {
    event.preventDefault();
    generate();
  });
  form.addEventListener("input", function () {
    saveForm();
    updateDurationHint();
  });
  form.addEventListener("change", function () {
    saveForm();
    generate({ quiet: true });
  });
  document.getElementById("btn-generate").addEventListener("click", function () {
    generate();
  });
  document.getElementById("btn-print").addEventListener("click", function () {
    if (generate({ quiet: true })) window.print();
  });
  document.getElementById("btn-reset").addEventListener("click", function () {
    try {
      window.localStorage.removeItem(STORAGE_KEY);
    } catch (error) {
      /* ignorieren */
    }
    window.location.reload();
  });
  document.getElementById("btn-yaml-apply").addEventListener("click", applyYaml);
  document.getElementById("btn-yaml-export").addEventListener("click", exportYaml);

  /* ------------------------------------------------- Share-Link kopieren */
  const SHARE_URL = "https://andih.github.io/turnierplaner/";

  function copyText(text) {
    if (navigator.clipboard && window.isSecureContext) {
      return navigator.clipboard.writeText(text);
    }
    return new Promise(function (resolve, reject) {
      try {
        const area = document.createElement("textarea");
        area.value = text;
        area.setAttribute("readonly", "");
        area.style.position = "fixed";
        area.style.top = "-1000px";
        document.body.appendChild(area);
        area.select();
        const ok = document.execCommand("copy");
        document.body.removeChild(area);
        if (ok) resolve();
        else reject(new Error("Kopieren nicht möglich"));
      } catch (error) {
        reject(error);
      }
    });
  }

  const copyButton = document.getElementById("btn-copy-link");
  if (copyButton) {
    copyButton.addEventListener("click", function () {
      const label = document.getElementById("btn-copy-link-label");
      copyText(SHARE_URL)
        .then(function () {
          if (label) label.textContent = "Link kopiert";
        })
        .catch(function () {
          if (label) label.textContent = "Bitte Adresse markieren";
        })
        .then(function () {
          window.setTimeout(function () {
            if (label) label.textContent = "Link kopieren";
          }, 2000);
        });
    });
  }

  /* ------------------------------------------------------ Turnier teilen */
  const shareButton = document.getElementById("btn-share");
  if (shareButton) {
    shareButton.addEventListener("click", function () {
      const label = document.getElementById("btn-share-label");
      if (!generate({ quiet: true })) return;
      copyText(currentShareUrl())
        .then(function () {
          if (label) label.textContent = "Link kopiert";
        })
        .catch(function () {
          showMessage("Link konnte nicht kopiert werden – bitte aus der Adresszeile übernehmen.", "error");
        })
        .then(function () {
          window.setTimeout(function () {
            if (label) label.textContent = "Turnier teilen";
          }, 2000);
        });
    });
  }

  /* Fragezeichen-Erklärungen für Screenreader beschriften */
  document.querySelectorAll(".help").forEach(function (node) {
    const tip = node.getAttribute("data-tip");
    if (tip) node.setAttribute("aria-label", "Erklärung: " + tip);
  });

  restoreForm();
  const openedFromLink = applyHashConfig();
  generate();
  if (openedFromLink) {
    // nach dem ersten Layout springen, sonst schiebt der Browser den Fragment-Sprung dazwischen
    window.requestAnimationFrame(focusPlan);
  }
})();
