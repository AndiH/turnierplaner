/*
 * Spielplan-Berechnung für die Website – Portierung von turnierplaner/scheduler.py.
 *
 * Bewusst als klassisches Script (kein ES-Modul), damit die Seite auch direkt
 * über file:// geöffnet und gedruckt werden kann. Die Portierung wird in
 * web/tests/compare.mjs gegen Referenzdaten aus der Python-Version geprüft.
 */
(function (root) {
  "use strict";

  const ROMAN_SUFFIX = /^(.*?)[\s-]+([IVX]{1,4})$/;

  /* ------------------------------------------------------------------ */
  /* Hilfsfunktionen                                                     */
  /* ------------------------------------------------------------------ */
  function inferClub(name) {
    const match = ROMAN_SUFFIX.exec(String(name).trim());
    return match ? match[1].trim() : String(name).trim();
  }

  function formatMinutes(minutes) {
    const hours = Math.floor(minutes / 60) % 24;
    const rest = minutes % 60;
    return String(hours).padStart(2, "0") + ":" + String(rest).padStart(2, "0");
  }

  function slotMinutes(settings) {
    return settings.gameDurationMinutes + settings.breakMinutes;
  }

  // Kleiner, schneller Pseudozufallsgenerator (mulberry32) für reproduzierbare
  // Varianten über "seed". Hinweis: nicht bit-identisch zum Python-Zufall.
  function makeRng(seed) {
    let state = (seed >>> 0) || 1;
    return function () {
      state = (state + 0x6d2b79f5) >>> 0;
      let t = state;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function plannedSlots(settings) {
    return Math.max(
      1,
      Math.floor(
        (settings.totalDurationMinutes + settings.breakMinutes) / slotMinutes(settings)
      )
    );
  }

  function buildTeams(names) {
    const teams = [];
    const seen = new Set();
    names.forEach(function (raw, index) {
      const entry = String(raw).trim();
      if (!entry) return;
      let name = entry;
      let club = inferClub(entry);
      const separator = entry.indexOf(":");
      if (separator > 0) {
        club = entry.slice(0, separator).trim();
        name = entry.slice(separator + 1).trim();
      }
      if (!name) throw new Error("Ungültiger Mannschaftseintrag: " + entry);
      if (seen.has(name)) throw new Error("Mannschaft doppelt aufgeführt: " + name);
      seen.add(name);
      teams.push({ name: name, club: club, index: index });
    });
    if (teams.length < 2) throw new Error("Es werden mindestens 2 Mannschaften benötigt");
    return teams;
  }

  /* ------------------------------------------------------------------ */
  /* Planung                                                             */
  /* ------------------------------------------------------------------ */
  function occupants(slot) {
    const names = new Set();
    slot.games.forEach(function (game) {
      names.add(game.teamA.name);
      names.add(game.teamB.name);
    });
    return names;
  }

  function allowedPairs(teams, sameClubAllowed) {
    const pairs = [];
    for (let i = 0; i < teams.length; i += 1) {
      for (let j = i + 1; j < teams.length; j += 1) {
        const a = teams[i];
        const b = teams[j];
        if (!sameClubAllowed && a.club === b.club) continue;
        pairs.push([a, b]);
      }
    }
    return pairs;
  }

  function windowOf(slots) {
    let windowSize = 0;
    slots.forEach(function (slot) {
      if (slot.games.length) windowSize = slot.number;
    });
    return windowSize;
  }

  function breaksOverWindow(slots, teams, windowSize) {
    const result = {};
    teams.forEach(function (team) {
      let count = 0;
      for (let index = 0; index < windowSize; index += 1) {
        if (!occupants(slots[index]).has(team.name)) count += 1;
      }
      result[team.name] = count;
    });
    return result;
  }

  function playSlots(slots, teams, windowSize) {
    const play = new Map();
    teams.forEach(function (team) {
      play.set(team.name, new Set());
    });
    for (let index = 0; index < windowSize; index += 1) {
      slots[index].games.forEach(function (game) {
        play.get(game.teamA.name).add(slots[index].number);
        play.get(game.teamB.name).add(slots[index].number);
      });
    }
    return play;
  }

  function streakStats(play, windowSize) {
    let longest = 0;
    let breakPairs = 0;
    let heavyGames = 0;
    let runBreak = 0;
    let runGame = 0;
    for (let number = 1; number <= windowSize; number += 1) {
      if (play.has(number)) {
        runGame += 1;
        runBreak = 0;
        if (runGame >= 3) heavyGames += 1;
      } else {
        if (runBreak >= 1) breakPairs += 1;
        runBreak += 1;
        runGame = 0;
        if (runBreak > longest) longest = runBreak;
      }
    }
    return [longest, breakPairs, heavyGames];
  }

  function cost(slots, teams, windowSize, fields) {
    const play = playSlots(slots, teams, windowSize);
    let maxStreak = 0;
    let pairs = 0;
    let heavy = 0;
    teams.forEach(function (team) {
      const stats = streakStats(play.get(team.name), windowSize);
      if (stats[0] > maxStreak) maxStreak = stats[0];
      pairs += stats[1];
      heavy += stats[2];
    });
    let lateSpare = 0;
    for (let index = 0; index < windowSize; index += 1) {
      const slot = slots[index];
      lateSpare += (fields - slot.games.length) * (windowSize + 1 - slot.number);
    }
    return [maxStreak, pairs, heavy, lateSpare];
  }

  function compareTuples(a, b) {
    for (let index = 0; index < a.length; index += 1) {
      if (a[index] < b[index]) return -1;
      if (a[index] > b[index]) return 1;
    }
    return 0;
  }

  function fits(game, slot, fields) {
    if (slot.games.length >= fields) return false;
    const names = occupants(slot);
    return !names.has(game.teamA.name) && !names.has(game.teamB.name);
  }

  function removeItem(list, item) {
    const index = list.indexOf(item);
    if (index >= 0) list.splice(index, 1);
  }

  function spreadBreaks(slots, teams, settings) {
    const windowSize = windowOf(slots);
    if (windowSize === 0 || settings.maxBreaksInARow <= 0) return;
    const active = slots.slice(0, windowSize);
    let best = cost(slots, teams, windowSize, settings.fields);

    for (let iteration = 0; iteration < 400; iteration += 1) {
      let improved = false;

      // a) Spiel in ein anderes Zeitfenster verschieben
      for (let s = 0; s < active.length && !improved; s += 1) {
        const slot = active[s];
        const games = slot.games.slice();
        for (let g = 0; g < games.length && !improved; g += 1) {
          const game = games[g];
          for (let t = 0; t < active.length; t += 1) {
            const target = active[t];
            if (target === slot || !fits(game, target, settings.fields)) continue;
            removeItem(slot.games, game);
            target.games.push(game);
            if (windowOf(slots) !== windowSize) {
              removeItem(target.games, game);
              slot.games.push(game);
              continue;
            }
            const attempt = cost(slots, teams, windowSize, settings.fields);
            if (compareTuples(attempt, best) < 0) {
              best = attempt;
              game.slot = target.number;
              improved = true;
              break;
            }
            removeItem(target.games, game);
            slot.games.push(game);
          }
        }
      }

      // b) zwei Spiele die Zeitfenster tauschen lassen
      for (let i = 0; i < active.length && !improved; i += 1) {
        const first = active[i];
        for (let j = i + 1; j < active.length && !improved; j += 1) {
          const second = active[j];
          const firstGames = first.games.slice();
          for (let a = 0; a < firstGames.length && !improved; a += 1) {
            const gameA = firstGames[a];
            const secondNames = occupants(second);
            if (secondNames.has(gameA.teamA.name) || secondNames.has(gameA.teamB.name)) continue;
            const secondGames = second.games.slice();
            for (let b = 0; b < secondGames.length; b += 1) {
              const gameB = secondGames[b];
              const firstNames = occupants(first);
              if (firstNames.has(gameB.teamA.name) || firstNames.has(gameB.teamB.name)) continue;
              removeItem(first.games, gameA);
              removeItem(second.games, gameB);
              first.games.push(gameB);
              second.games.push(gameA);
              const attempt = cost(slots, teams, windowSize, settings.fields);
              if (compareTuples(attempt, best) < 0) {
                best = attempt;
                const slotNumber = gameA.slot;
                gameA.slot = gameB.slot;
                gameB.slot = slotNumber;
                improved = true;
                break;
              }
              removeItem(first.games, gameB);
              removeItem(second.games, gameA);
              first.games.push(gameA);
              second.games.push(gameB);
            }
          }
        }
      }

      if (!improved) return;
    }
  }

  function enforceBreaks(slots, teams, settings) {
    if (settings.minBreaksPerTeam <= 0) return;
    for (let iteration = 0; iteration < 500; iteration += 1) {
      const windowSize = windowOf(slots);
      if (windowSize === 0) return;
      const breaks = breaksOverWindow(slots, teams, windowSize);
      const short = teams.filter(function (team) {
        return breaks[team.name] < settings.minBreaksPerTeam;
      });
      if (!short.length) return;
      let moved = false;
      for (let index = 0; index < short.length && !moved; index += 1) {
        const team = short[index];
        const own = [];
        slots.forEach(function (slot) {
          slot.games.forEach(function (game) {
            if (team.name === game.teamA.name || team.name === game.teamB.name) {
              own.push([slot, game]);
            }
          });
        });
        for (let o = own.length - 1; o >= 0 && !moved; o -= 1) {
          const slot = own[o][0];
          const game = own[o][1];
          for (let t = windowSize; t < slots.length; t += 1) {
            const target = slots[t];
            if (target.games.length >= settings.fields) continue;
            const names = occupants(target);
            if (names.has(game.teamA.name) || names.has(game.teamB.name)) continue;
            removeItem(slot.games, game);
            game.slot = target.number;
            target.games.push(game);
            moved = true;
            break;
          }
        }
      }
      if (!moved) return;
    }
  }

  function createSchedule(teams, settings, startMinutes) {
    const start = typeof startMinutes === "number" ? startMinutes : 10 * 60;
    const pairs = allowedPairs(teams, settings.sameClubAllowed);
    const slotCount = plannedSlots(settings);
    const capacity = slotCount * settings.fields;
    const step = slotMinutes(settings);

    const slots = [];
    for (let index = 0; index < slotCount; index += 1) {
      const from = start + index * step;
      slots.push({
        number: index + 1,
        start: from,
        end: from + settings.gameDurationMinutes,
        games: [],
      });
    }

    // Deterministische Grundordnung (wie sorted(..., key=(club, name, club, name)))
    const pairOrder = pairs.slice().sort(function (x, y) {
      const left = [x[0].club, x[0].name, x[1].club, x[1].name];
      const right = [y[0].club, y[0].name, y[1].club, y[1].name];
      for (let index = 0; index < left.length; index += 1) {
        if (left[index] < right[index]) return -1;
        if (left[index] > right[index]) return 1;
      }
      return 0;
    });
    // seed nur für Varianten nötig; ohne seed ist die Reihenfolge vollständig deterministisch.
    const rng = typeof settings.seed === "number" ? makeRng(settings.seed) : null;
    const noise = pairOrder.map(function () {
      return rng ? rng() : 0;
    });

    const played = new Map();
    const idle = new Map();
    const playedPrev = new Map();
    const runBreak = new Map();
    teams.forEach(function (team) {
      played.set(team.name, 0);
      idle.set(team.name, 0);
      playedPrev.set(team.name, false);
      runBreak.set(team.name, 0);
    });

    const remaining = pairOrder.slice();
    const scheduledKeys = new Set();
    let gameNumber = 0;

    function wouldBlockBreaks(team, slotIndex) {
      if (settings.minBreaksPerTeam <= 0) return false;
      const restAfter = slotCount - slotIndex - 1;
      return idle.get(team.name) + restAfter < settings.minBreaksPerTeam;
    }

    slots.forEach(function (slot, slotIndex) {
      for (let round = 0; round < settings.fields; round += 1) {
        let best = null;
        let bestIndex = -1;
        for (let p = 0; p < remaining.length; p += 1) {
          const pair = remaining[p];
          const a = pair[0];
          const b = pair[1];
          const names = occupants(slot);
          if (names.has(a.name) || names.has(b.name)) continue;
          if (wouldBlockBreaks(a, slotIndex) || wouldBlockBreaks(b, slotIndex)) continue;
          const score = [
            played.get(a.name) + played.get(b.name),
            -(runBreak.get(a.name) + runBreak.get(b.name)),
            (playedPrev.get(a.name) ? 1 : 0) + (playedPrev.get(b.name) ? 1 : 0),
            noise[p],
          ];
          if (best === null || compareTuples(score, best) < 0) {
            best = score;
            bestIndex = p;
          }
        }
        if (bestIndex < 0) break;
        const pair = remaining[bestIndex];
        gameNumber += 1;
        slot.games.push({
          number: gameNumber,
          slot: slot.number,
          fieldNo: slot.games.length + 1,
          teamA: pair[0],
          teamB: pair[1],
        });
        played.set(pair[0].name, played.get(pair[0].name) + 1);
        played.set(pair[1].name, played.get(pair[1].name) + 1);
        scheduledKeys.add([pair[0].name, pair[1].name].sort().join("\u0000"));
        remaining.splice(bestIndex, 1);
      }
      teams.forEach(function (team) {
        const plays = occupants(slot).has(team.name);
        playedPrev.set(team.name, plays);
        if (plays) {
          runBreak.set(team.name, 0);
        } else {
          idle.set(team.name, idle.get(team.name) + 1);
          runBreak.set(team.name, runBreak.get(team.name) + 1);
        }
      });
    });

    // --- Nachbesserung: fehlende Paarungen in freie Plätze einsortieren ---
    const unscheduled = pairOrder.filter(function (pair) {
      return !scheduledKeys.has([pair[0].name, pair[1].name].sort().join("\u0000"));
    });
    if (unscheduled.length && pairs.length <= capacity) {
      const gamesSoFar = new Map();
      teams.forEach(function (team) {
        gamesSoFar.set(team.name, 0);
      });
      slots.forEach(function (slot) {
        slot.games.forEach(function (game) {
          gamesSoFar.set(game.teamA.name, gamesSoFar.get(game.teamA.name) + 1);
          gamesSoFar.set(game.teamB.name, gamesSoFar.get(game.teamB.name) + 1);
        });
      });
      const maxGames = slotCount - settings.minBreaksPerTeam;
      let progress = true;
      while (unscheduled.length && progress) {
        progress = false;
        for (let u = 0; u < unscheduled.length && !progress; u += 1) {
          const pair = unscheduled[u];
          const a = pair[0];
          const b = pair[1];
          if (gamesSoFar.get(a.name) >= maxGames || gamesSoFar.get(b.name) >= maxGames) continue;
          for (let s = 0; s < slots.length; s += 1) {
            const slot = slots[s];
            if (slot.games.length >= settings.fields) continue;
            const names = occupants(slot);
            if (names.has(a.name) || names.has(b.name)) continue;
            gameNumber += 1;
            slot.games.push({
              number: gameNumber,
              slot: slot.number,
              fieldNo: slot.games.length + 1,
              teamA: a,
              teamB: b,
            });
            gamesSoFar.set(a.name, gamesSoFar.get(a.name) + 1);
            gamesSoFar.set(b.name, gamesSoFar.get(b.name) + 1);
            unscheduled.splice(u, 1);
            progress = true;
            break;
          }
        }
      }
    }

    // --- Pausen-Regel durchsetzen, dann Pausen streuen --------------------
    enforceBreaks(slots, teams, settings);
    spreadBreaks(slots, teams, settings);

    // --- Einheitliche Nummerierung in zeitlicher Reihenfolge --------------
    let counter = 0;
    slots.forEach(function (slot) {
      slot.games.sort(function (x, y) {
        return x.number - y.number;
      });
      slot.games.forEach(function (game, position) {
        counter += 1;
        game.number = counter;
        game.fieldNo = position + 1;
      });
    });

    // --- Kennzahlen -------------------------------------------------------
    const windowSize = windowOf(slots);
    const play = playSlots(slots, teams, windowSize);
    const teamStats = teams.map(function (team) {
      const own = [];
      slots.forEach(function (slot) {
        slot.games.forEach(function (game) {
          if (team.name === game.teamA.name || team.name === game.teamB.name) own.push(game);
        });
      });
      own.sort(function (x, y) {
        return x.slot - y.slot;
      });
      const pauseSlots = [];
      for (let index = 0; index < windowSize; index += 1) {
        if (!occupants(slots[index]).has(team.name)) pauseSlots.push(slots[index]);
      }
      return {
        team: team,
        games: own,
        pauseSlots: pauseSlots,
        played: own.length,
        breaks: pauseSlots.length,
        longestBreakRun: streakStats(play.get(team.name), windowSize)[0],
      };
    });

    const teamStatsByName = {};
    teamStats.forEach(function (stats) {
      teamStatsByName[stats.team.name] = stats;
    });

    const schedule = {
      teams: teams,
      slots: slots,
      plannedSlots: slotCount,
      windowSlots: windowSize,
      capacity: capacity,
      gameDuration: settings.gameDurationMinutes,
      breakDuration: settings.breakMinutes,
      totalDuration: settings.totalDurationMinutes,
      fields: settings.fields,
      pairingsTotal: pairs.length,
      maxBreakStreak: teamStats.reduce(function (acc, stats) {
        return Math.max(acc, stats.longestBreakRun);
      }, 0),
      unscheduledPairs: unscheduled.map(function (pair) {
        return [pair[0].name, pair[1].name];
      }),
      notes: [],
      warnings: [],
      teamStats: teamStats,
      teamStatsByName: teamStatsByName,
      games: slots.reduce(function (acc, slot) {
        return acc.concat(slot.games);
      }, []),
    };
    schedule.activeSlots = slots.slice(0, windowSize);
    schedule.usedSlots = slots.filter(function (slot) {
      return slot.games.length > 0;
    }).length;
    schedule.lastEnd = windowSize
      ? slots[windowSize - 1].end
      : null;
    schedule.label = function (slot) {
      return formatMinutes(slot.start) + "–" + formatMinutes(slot.end);
    };
    schedule.pairing = function (game) {
      return game.teamA.name + " – " + game.teamB.name;
    };
    schedule.perField = function () {
      const result = [];
      for (let field = 1; field <= settings.fields; field += 1) {
        result.push({
          fieldNo: field,
          games: schedule.games.filter(function (game) {
            return game.fieldNo === field;
          }),
        });
      }
      return result;
    };

    addNotes(schedule, settings);
    return schedule;
  }

  function addNotes(schedule, settings) {
    const notes = schedule.notes;
    const warnings = schedule.warnings;

    const counts = schedule.teamStats.map(function (stats) {
      return stats.played;
    });
    if (counts.length && Math.max.apply(null, counts) - Math.min.apply(null, counts) > 1) {
      warnings.push(
        "Unfaire Spielverteilung: zwischen " +
          Math.min.apply(null, counts) +
          " und " +
          Math.max.apply(null, counts) +
          " Spielen pro Mannschaft"
      );
    }

    if (schedule.unscheduledPairs.length) {
      notes.push(
        schedule.unscheduledPairs.length +
          " von " +
          schedule.pairingsTotal +
          " möglichen Paarungen passen nicht in die verfügbare Zeit (bzw. sind mit der Pausen-Regel nicht vereinbar)."
      );
    } else if (
      schedule.pairingsTotal <= schedule.capacity &&
      schedule.games.length < schedule.pairingsTotal
    ) {
      warnings.push("Nicht alle möglichen Paarungen konnten eingeplant werden (Platzierungskonflikt).");
    }

    if (schedule.pairingsTotal < schedule.capacity) {
      notes.push(
        "Zu wenig Teams, um die verfügbare Zeit voll auszufüllen: " +
          schedule.pairingsTotal +
          " mögliche Paarungen, " +
          schedule.capacity +
          " Plätze. Das Turnier endet entsprechend früher."
      );
    }

    const mins = settings.minBreaksPerTeam;
    if (mins > 0) {
      const short = schedule.teamStats
        .filter(function (stats) {
          return stats.breaks < mins;
        })
        .map(function (stats) {
          return stats.team.name;
        })
        .sort();
      if (short.length) {
        warnings.push(
          "Mindestzahl an Pausen nicht für alle Mannschaften erreichbar: " + short.join(", ")
        );
      } else {
        notes.push(
          "Jede Mannschaft hat mindestens " +
            mins +
            " Pause(n) (Zeitfenster des Turniers ohne eigenes Spiel)."
        );
      }
    }

    const target = settings.maxBreaksInARow;
    if (target > 0) {
      const worst = schedule.maxBreakStreak;
      if (worst <= target) {
        notes.push("Keine Mannschaft pausiert mehr als " + target + " Zeitfenster hintereinander.");
      } else {
        const longestTeams = schedule.teamStats
          .filter(function (stats) {
            return stats.longestBreakRun === worst;
          })
          .map(function (stats) {
            return stats.team.name;
          })
          .sort();
        warnings.push(
          worst +
            " Pausen hintereinander bei " +
            longestTeams.join(", ") +
            " (Ziel: höchstens " +
            target +
            "); mit dieser Mannschafts- und Feldzahl nicht besser darstellbar."
        );
      }
    }
  }

  /* ------------------------------------------------------------------ */
  /* Öffentlich                                                          */
  /* ------------------------------------------------------------------ */
  const api = {
    inferClub: inferClub,
    buildTeams: buildTeams,
    allowedPairs: allowedPairs,
    plannedSlots: plannedSlots,
    formatMinutes: formatMinutes,
    createSchedule: createSchedule,
    streakStats: streakStats,
    cost: cost,
    occupants: occupants,
  };

  root.TurnierPlaner = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
