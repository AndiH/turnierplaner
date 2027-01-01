/*
 * Lesen und Schreiben der Turnierkonfiguration (gleiche Struktur wie config.example.yaml).
 * Wird von der Website und vom Node-Test (web/tests/config-check.mjs) genutzt.
 */
(function (root) {
  "use strict";

  function splitComment(text) {
    let quote = null;
    for (let index = 0; index < text.length; index += 1) {
      const char = text[index];
      if (quote) {
        if (char === quote) quote = null;
        continue;
      }
      if (char === '"' || char === "'") {
        quote = char;
        continue;
      }
      if (char === "#" && (index === 0 || /\s/.test(text[index - 1]))) {
        return text.slice(0, index);
      }
    }
    return text;
  }

  function unquote(text) {
    const trimmed = text.trim();
    if (trimmed.length >= 2) {
      const first = trimmed[0];
      const last = trimmed[trimmed.length - 1];
      if ((first === '"' && last === '"') || (first === "'" && last === "'")) {
        return trimmed.slice(1, -1);
      }
    }
    return trimmed;
  }

  function parseScalar(text) {
    const value = unquote(splitComment(text).trim());
    if (value === "") return null;
    if (value === "true") return true;
    if (value === "false") return false;
    if (value === "null" || value === "~") return null;
    if (value.startsWith("[") && value.endsWith("]")) {
      const inner = value.slice(1, -1).trim();
      if (!inner) return [];
      return inner.split(",").map(function (part) {
        return parseScalar(part);
      });
    }
    if (/^-?\d+$/.test(value)) return Number(value);
    if (/^-?\d+\.\d+$/.test(value)) return Number(value);
    return value;
  }

  /** Turnierkonfiguration aus YAML-Text lesen (Teilmenge von config.example.yaml). */
  function parseConfigYaml(text) {
    const root = {};
    const stack = [{ indent: -1, container: root, key: null }];

    String(text)
      .split(/\r?\n/)
      .forEach(function (raw) {
        if (!raw.trim() || raw.trim().startsWith("#")) return;
        const indent = raw.length - raw.replace(/^\s+/, "").length;
        const content = raw.trim();
        while (stack.length > 1 && indent <= stack[stack.length - 1].indent) stack.pop();
        const top = stack[stack.length - 1];

        if (content === "-" || content.startsWith("- ")) {
          if (!Array.isArray(top.container)) {
            const parentFrame = stack[stack.length - 2];
            const list = [];
            if (Array.isArray(parentFrame.container)) {
              parentFrame.container.push(list);
            } else {
              parentFrame.container[top.key] = list;
            }
            top.container = list;
          }
          const itemText = content.replace(/^-\s*/, "").trim();
          const separator = itemText.indexOf(":");
          if (separator > 0 && !/^["']/.test(itemText)) {
            const item = {};
            item[itemText.slice(0, separator).trim()] = parseScalar(itemText.slice(separator + 1));
            top.container.push(item);
            stack.push({ indent: indent, container: item, key: null });
          } else {
            top.container.push(parseScalar(itemText));
          }
          return;
        }

        const separator = content.indexOf(":");
        if (separator < 0) return;
        // Schlüssel können in Anführungszeichen stehen (z. B. in teams.vereine).
        const key = parseScalar(content.slice(0, separator));
        if (key === null || key === "") return;
        // Kommentar schon hier entfernen: "hinweise:   # Erklärung" ist kein Wert.
        const rest = splitComment(content.slice(separator + 1)).trim();
        if (!rest) {
          const child = {};
          top.container[key] = child;
          stack.push({ indent: indent, container: child, key: key });
        } else {
          top.container[key] = parseScalar(rest);
        }
      });

    const turnier = root.turnier || {};
    const zeit = root.zeit || {};
    const regeln = root.regeln || {};
    const teamsSection = root.teams || {};
    let teamNames = [];
    if (Array.isArray(teamsSection)) {
      teamNames = teamsSection.map(String);
    } else if (Array.isArray(teamsSection.liste)) {
      teamNames = teamsSection.liste.map(String);
    }
    const clubs = {};
    if (teamsSection && teamsSection.vereine && typeof teamsSection.vereine === "object") {
      Object.keys(teamsSection.vereine).forEach(function (name) {
        clubs[name] = String(teamsSection.vereine[name]);
      });
    }

    return {
      title: turnier.titel == null ? "Handballturnier" : String(turnier.titel),
      date: turnier.datum == null ? "" : String(turnier.datum),
      startTime: turnier.startzeit == null ? "10:00" : String(turnier.startzeit),
      location: turnier.ort == null ? "" : String(turnier.ort),
      teamNames: teamNames,
      clubs: clubs,
      fields: root.felder == null ? 2 : Number(root.felder),
      gameDurationMinutes: zeit.spieldauer_minuten == null ? 10 : Number(zeit.spieldauer_minuten),
      breakMinutes: zeit.pause_minuten == null ? 4 : Number(zeit.pause_minuten),
      totalDurationMinutes: zeit.verfuegbare_zeit_minuten == null ? 120 : Number(zeit.verfuegbare_zeit_minuten),
      sameClubAllowed: regeln.gleicher_verein_erlaubt === true,
      minBreaksPerTeam: regeln.min_pausen_pro_team == null ? 0 : Number(regeln.min_pausen_pro_team),
      maxBreaksInARow: regeln.max_pausen_in_folge == null ? 2 : Number(regeln.max_pausen_in_folge),
      seed: regeln.seed == null ? "" : String(regeln.seed),
      showResults: root.ergebnisse !== false,
      notes: Array.isArray(root.hinweise) ? root.hinweise.map(String) : [],
    };
  }

  function yamlString(value) {
    return '"' + String(value).replace(/\\/g, "\\\\").replace(/"/g, '\\"') + '"';
  }

  /** Konfiguration als YAML schreiben (kompatibel zu config.example.yaml). */
  function toConfigYaml(config) {
    const lines = [];
    lines.push("# Erzeugt mit turnierplaner-web");
    lines.push("turnier:");
    lines.push("  titel: " + yamlString(config.title));
    lines.push("  datum: " + yamlString(config.date));
    lines.push("  startzeit: " + yamlString(config.startTime));
    lines.push("  ort: " + yamlString(config.location));
    lines.push("");
    lines.push("teams:");
    lines.push("  liste:");
    (config.teamNames || []).forEach(function (name) {
      lines.push("    - " + yamlString(name));
    });
    if (config.clubs && Object.keys(config.clubs).length) {
      lines.push("  vereine:");
      Object.keys(config.clubs).forEach(function (name) {
        lines.push("    " + yamlString(name) + ": " + yamlString(config.clubs[name]));
      });
    }
    lines.push("");
    lines.push("felder: " + Number(config.fields));
    lines.push("");
    lines.push("zeit:");
    lines.push("  spieldauer_minuten: " + Number(config.gameDurationMinutes));
    lines.push("  pause_minuten: " + Number(config.breakMinutes));
    lines.push("  verfuegbare_zeit_minuten: " + Number(config.totalDurationMinutes));
    lines.push("");
    lines.push("regeln:");
    lines.push("  gleicher_verein_erlaubt: " + (config.sameClubAllowed ? "true" : "false"));
    lines.push("  min_pausen_pro_team: " + Number(config.minBreaksPerTeam));
    lines.push("  max_pausen_in_folge: " + Number(config.maxBreaksInARow));
    if (config.seed !== "" && config.seed != null) {
      lines.push("  seed: " + Number(config.seed));
    }
    lines.push("");
    lines.push("hinweise:");
    (config.notes || []).forEach(function (note) {
      lines.push("  - " + yamlString(note));
    });
    lines.push("");
    lines.push("ergebnisse: " + (config.showResults ? "true" : "false"));
    return lines.join("\n") + "\n";
  }

  /** Eingefügte Mannschaftsliste lesen (eine Mannschaft pro Zeile). */
  function parseTeamList(text) {
    return String(text)
      .split(/\r?\n/)
      .map(function (line) {
        return splitComment(line).trim();
      })
      .filter(function (line) {
        return line.length > 0;
      })
      .map(function (line) {
        return unquote(line.replace(/^-\s*/, "").trim());
      })
      .filter(function (line) {
        return line.length > 0;
      });
  }

  /**
   * Einstellungen base64url-kodiert für den Link (#cfg=…):
   * Text (YAML) → UTF-8 → base64url ohne Auffüllzeichen. Läuft in Browser und Node.
   */
  function encodeHashConfig(text) {
    const bytes = new TextEncoder().encode(String(text));
    let binary = "";
    for (let index = 0; index < bytes.length; index += 1) {
      binary += String.fromCharCode(bytes[index]);
    }
    return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  }

  function decodeHashConfig(payload) {
    let base = String(payload).replace(/-/g, "+").replace(/_/g, "/");
    while (base.length % 4) base += "=";
    const binary = atob(base);
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index += 1) {
      bytes[index] = binary.charCodeAt(index);
    }
    return new TextDecoder("utf-8").decode(bytes);
  }

  const api = {
    parseConfigYaml: parseConfigYaml,
    parseTeamList: parseTeamList,
    toConfigYaml: toConfigYaml,
    parseScalar: parseScalar,
    encodeHashConfig: encodeHashConfig,
    decodeHashConfig: decodeHashConfig,
  };
  root.TurnierConfig = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
