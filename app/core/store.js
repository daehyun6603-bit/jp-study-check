/* Iroha.store: the records channel.
   Every read and write of study records goes through window.IROHA_STORAGE, which wraps the
   in-memory session storage (window.IROHA_SESSION_STORAGE) built by the keep-layer boot code.
   Same API, semantics, error messages, events and revision key as the old v46 prelude:
   - every real write bumps "iroha_storage_revision_v1" and fires "study-sync-local-write";
   - a changed revision (another tab) is a conflict and blocks writes;
   - writes during startup are staged until IROHA_STARTUP_RECORDS.prepare()/apply();
   - failed writes go to a recovery map and are retried by retry(). */
(() => {
  "use strict";
  const REVISION_KEY = "iroha_storage_revision_v1";
  const session = () => window.IROHA_SESSION_STORAGE;

  const recovery = new Map(); // key -> value (string|null) of writes that failed
  const staged = new Map(); // startup writes, applied by IROHA_STARTUP_RECORDS.apply()
  const original = {}; // raw jp_* values at load
  let knownRevision = null;
  let readFailed = false;
  let conflict = false;
  let transactionDepth = 0;
  let statusQueued = false;
  let startup = true;
  let migrationPending = false;
  let gradeHandler = null; // set by grade(); called when a write fails
  let buffer = null; // write buffer of a buffered transaction

  const STORAGE_ERROR = "IROHAStorageError";
  const CONFLICT_ERROR = "IROHAConflictError";
  const namedError = (message, name) => Object.assign(new Error(message), { name });

  /** Fires one "iroha-storage-status" event per microtask. */
  function announceStatus() {
    if (statusQueued) return;
    statusQueued = true;
    queueMicrotask(() => {
      statusQueued = false;
      window.dispatchEvent(new Event("iroha-storage-status"));
    });
  }

  try {
    knownRevision = session().getItem(REVISION_KEY);
    for (let i = 0; i < session().length; i++) {
      const key = session().key(i);
      if (key?.startsWith("jp_")) original[key] = session().getItem(key);
    }
  } catch {
    readFailed = true;
    announceStatus();
  }

  /** True while the revision still matches ours and reads work. */
  function healthy() {
    try {
      if (!conflict && session().getItem(REVISION_KEY) !== knownRevision) {
        conflict = true;
        announceStatus();
      }
    } catch {
      readFailed = true;
      announceStatus();
    }
    return !conflict && !readFailed;
  }

  /** Raw write: checks, writes, verifies, bumps the revision and announces the change. */
  function writeNow(key, value) {
    if (!healthy())
      throw namedError("최신 기록과 저장 상태를 먼저 확인해 주세요.", conflict ? CONFLICT_ERROR : STORAGE_ERROR);
    const previous = session().getItem(key);
    if (previous === value && !recovery.has(key)) return;
    if (value === null) session().removeItem(key);
    else session().setItem(key, value);
    if (session().getItem(key) !== value) throw new Error("저장 결과 확인 실패");
    const revision = Date.now().toString(36) + ":" + Math.random().toString(36).slice(2);
    session().setItem(REVISION_KEY, revision);
    knownRevision = revision;
    window.dispatchEvent(new CustomEvent("study-sync-local-write", { detail: { key, previous, value } }));
  }

  /** Logical write (value null = remove): staged, buffered, direct or kept for recovery. */
  function write(key, value) {
    key = String(key);
    if (startup) {
      if (migrationPending) throw new Error("기존 기록 변경 내용을 먼저 확인해 주세요.");
      healthy();
      staged.set(key, value);
      return;
    }
    if (migrationPending) throw new Error("기존 기록 변경 내용을 먼저 확인해 주세요.");
    if (buffer) {
      buffer.set(key, value);
      return;
    }
    if (transactionDepth) return writeNow(key, value);
    try {
      writeNow(key, value);
      if (recovery.delete(key)) announceStatus();
    } catch (error) {
      if (error.name === CONFLICT_ERROR) throw error;
      recovery.set(key, value);
      announceStatus();
      if (gradeHandler?.()) return;
      throw error;
    }
  }

  const storage = {
    getItem(key) {
      key = String(key);
      if (buffer?.has(key)) return buffer.get(key);
      if (startup && staged.has(key)) return staged.get(key);
      if (!transactionDepth && recovery.has(key)) return recovery.get(key);
      try {
        return session().getItem(key);
      } catch (error) {
        readFailed = true;
        announceStatus();
        throw error;
      }
    },
    setItem: (key, value) => write(key, String(value)),
    removeItem: (key) => write(key, null),
    status: () => {
      healthy();
      return {
        pending: recovery.size,
        readFailed,
        conflict,
        migrationPending,
        unsaved: recovery.size > 0 || readFailed || conflict || migrationPending,
      };
    },
    retry() {
      if (conflict || migrationPending) return false;
      if (startup) {
        location.reload();
        return false;
      }
      try {
        session().getItem("jp_srs_v6");
        readFailed = false;
      } catch {
        readFailed = true;
      }
      if (!healthy()) return false;
      for (const [key, value] of recovery) {
        try {
          writeNow(key, value);
          recovery.delete(key);
        } catch {}
      }
      announceStatus();
      return !storage.status().unsaved;
    },
    /** Runs fn with a handler that may accept a failed write (truthy = keep value for recovery). */
    grade(fn, handler) {
      const previous = gradeHandler;
      gradeHandler = handler;
      try {
        return fn();
      } finally {
        gradeHandler = previous;
      }
    },
    /** Runs fn as one unit. No rollback here; IROHA_REVIEW_POLICY.commit() rolls back. */
    transaction(fn) {
      const runBuffered = () => {
        const parent = buffer;
        const own = new Map(parent || []);
        buffer = own;
        try {
          const result = fn();
          for (const [key, value] of own) (parent || recovery).set(key, value);
          announceStatus();
          return result;
        } finally {
          buffer = parent;
        }
      };
      const canBuffer = () => gradeHandler && !readFailed && !conflict && !migrationPending && !startup;
      if (storage.status().unsaved) {
        if (canBuffer() && recovery.size) return runBuffered();
        throw namedError("미저장 기록과 기존 기록 변경을 먼저 확인해 주세요.", STORAGE_ERROR);
      }
      try {
        transactionDepth++;
        try {
          return fn();
        } finally {
          transactionDepth--;
        }
      } catch (error) {
        if (canBuffer() && [STORAGE_ERROR, "QuotaExceededError", "SecurityError"].includes(error.name))
          return runBuffered();
        throw error;
      }
    },
  };

  // ---------- startup staging ----------
  const MIGRATION_KEYS =
    /^jp_(srs|skill|wrongnote|chapter_done|growth|daily_activity|study_days|weak|mock|grammar_mastery_srs|kanji|mastered_word_check)/;

  function sortedDeep(value) {
    if (Array.isArray(value)) return value.map(sortedDeep);
    if (value && typeof value === "object")
      return Object.fromEntries(Object.keys(value).sort().map((k) => [k, sortedDeep(value[k])]));
    return value;
  }

  /** The part of a stored value that counts as a real change (cosmetic fields dropped). */
  function comparable(key, raw) {
    try {
      const value = JSON.parse(raw);
      if (!value || typeof value !== "object" || Array.isArray(value)) return raw;
      if (key === "jp_srs_v6") {
        const records = {};
        for (const [k, rec] of Object.entries(value)) {
          if (!rec || typeof rec !== "object" || Array.isArray(rec)) {
            records[k] = rec;
            continue;
          }
          const copy = { ...rec };
          for (const field of ["responseSamples", "avgResponseMs", "lastResponseMs"])
            if (copy[field] === 0) delete copy[field];
          records[k] = copy;
        }
        return JSON.stringify(records);
      }
      if (key === "jp_mastered_word_check_v1" && value.history && typeof value.history === "object" && !Array.isArray(value.history))
        return JSON.stringify(value.history);
      if (key === "jp_kanji_reading_v1" && value.records && typeof value.records === "object" && !Array.isArray(value.records))
        return JSON.stringify(value.records);
      if (key === "jp_wrongnote" && Array.isArray(value.items)) return JSON.stringify(value.items);
    } catch {}
    return raw;
  }

  function sameValue(a, b) {
    if (a === b) return true;
    try {
      return JSON.stringify(sortedDeep(JSON.parse(a))) === JSON.stringify(sortedDeep(JSON.parse(b)));
    } catch {
      return false;
    }
  }

  /** Staged changes to existing learning records: [{key, before, after}]. */
  function startupChanges() {
    return [...staged]
      .filter(([key, after]) => {
        if (!Object.hasOwn(original, key) || !MIGRATION_KEYS.test(key)) return false;
        const before = original[key];
        const exact = before === after;
        return !sameValue(exact ? before : comparable(key, before), exact ? after : comparable(key, after));
      })
      .map(([key, after]) => ({ key, before: original[key], after }));
  }

  /** Writes every staged value; on failure rolls back and blocks writes (migrationPending). */
  function applyStartup() {
    if (!healthy()) throw new Error("다른 탭의 최신 기록과 저장 상태를 확인한 뒤 다시 열어 주세요.");
    const written = [];
    try {
      for (const [key, value] of staged) {
        const current = session().getItem(key);
        if (current !== value) {
          written.push([key, current, value]);
          writeNow(key, value);
        }
      }
    } catch {
      let restored = true;
      for (const [key, before, after] of written.reverse()) {
        try {
          const now = session().getItem(key);
          if (now !== after && now !== before) {
            restored = false;
            continue;
          }
          if (before === null) session().removeItem(key);
          else session().setItem(key, before);
          if (session().getItem(key) !== before) restored = false;
        } catch {
          restored = false;
        }
      }
      if (!conflict) {
        try {
          if (knownRevision === null) session().removeItem(REVISION_KEY);
          else session().setItem(REVISION_KEY, knownRevision);
        } catch {
          restored = false;
        }
      }
      migrationPending = true;
      announceStatus();
      throw new Error(
        restored
          ? "기록을 저장하지 못해 기존 값으로 되돌렸어요. 저장 공간을 확인한 뒤 다시 적용해 주세요."
          : "기록 정리를 완료하지 못했어요. 서버에 보관한 원본은 유지됩니다. DB 연결 후 다시 시도해 주세요.",
      );
    }
    startup = false;
    migrationPending = false;
    staged.clear();
    announceStatus();
    return true;
  }

  window.IROHA_STORAGE = Object.freeze(storage);
  window.IROHA_STARTUP_RECORDS = Object.freeze({
    original: () => ({ ...original }),
    changes: startupChanges,
    /** Returns true when existing records would change (the user must confirm; nothing written). */
    prepare: () => {
      if (readFailed || conflict) {
        announceStatus();
        return false;
      }
      migrationPending = startupChanges().length > 0;
      if (!migrationPending) applyStartup();
      return migrationPending;
    },
    apply: applyStartup,
    pending: () => migrationPending,
  });
  window.addEventListener("beforeunload", (event) => {
    if (recovery.size || readFailed) {
      event.preventDefault();
      event.returnValue = "";
    }
  });

  // ---------- small helpers ----------
  /** Raw string or fallback; never throws. */
  function get(key, fallback = null) {
    try {
      const value = storage.getItem(key);
      return value === null ? fallback : value;
    } catch {
      return fallback;
    }
  }
  /** Returns true on success; failures go to the recovery map and never throw. */
  function set(key, value) {
    try {
      storage.setItem(key, value);
      return true;
    } catch {
      return false;
    }
  }
  function remove(key) {
    try {
      storage.removeItem(key);
      return true;
    } catch {
      return false;
    }
  }
  const parseJSON = (raw, fallback) => {
    try {
      return raw == null ? fallback : JSON.parse(raw);
    } catch {
      return fallback;
    }
  };
  const getJSON = (key, fallback = null) => parseJSON(get(key, null), fallback);
  const setJSON = (key, value) => set(key, JSON.stringify(value));

  /** Writes several keys ([[key, value]], values are JSON-stringified) as one unit; on error
      restores the earlier values in reverse order (old IROHA_REVIEW_POLICY.commit). */
  function commit(entries) {
    const serialized = entries.map(([key, value]) => [key, JSON.stringify(value)]);
    const before = serialized.map(([key]) => [key, storage.getItem(key)]);
    return storage.transaction(() => {
      const attempted = [];
      try {
        for (let i = 0; i < serialized.length; i++) {
          const [key, raw] = serialized[i];
          // A duplicate key is not skipped: the earlier entry may have changed it.
          if (raw === before[i][1] && !attempted.some(([prior]) => prior === key)) continue;
          attempted.push(before[i]);
          storage.setItem(key, raw);
        }
      } catch (error) {
        let restored = true;
        for (const [key, raw] of attempted.reverse()) {
          try {
            if (raw === null) storage.removeItem(key);
            else storage.setItem(key, raw);
          } catch {
            restored = false;
          }
        }
        if (!restored)
          throw namedError(
            "학습 기록 저장과 복구를 완료하지 못했어요. 임시 기록을 보관하고 저장 상태를 확인해 주세요.",
            STORAGE_ERROR,
          );
        throw error;
      }
    });
  }

  // ---------- backup snapshot ----------
  /** Keys whose non-blank value must be JSON. Owners add their keys (exam units are added by content.js). */
  const BACKUP_JSON_KEYS = new Set([
    // v46 base list
    "jp_srs_v6", "jp_skill_v1", "jp_wrongnote", "jp_active_ch", "jp_quick_stats_v1", "jp_growth_v1",
    "jp_daily_activity_v1", "jp_study_days_v1", "jp_weak_streak_v1", "jp_weak_escape_v1", "jp_recent_served_v2",
    "jp_daily_round_counts_v2", "jp_vocab_round_state_v3", "jp_daily40_known_today_v1", "jp_daily40_session_v1",
    "jp_smart_daily_v1", "jp_smart_daily_session_v1", "jp_srs_sense_migration_v1", "jp_skill_legacy_ambiguous_v1",
    "jp_identity_migration_v1", "jp_srs_legacy_unresolved_v1", "jp_skill_legacy_unresolved_v2",
    "jp_content_inventory_v1", "jp_fresh_content_batches_v1", "jp_weak_rescue_schedule_v1", "jp_word_check_v1",
    "jp_word_check_preferences_v1",
    // later additions in the old app (final set = union)
    "jp_rebuild_daily_plan_v1", "jp_exam_new_catalog_v3", "jp_rebuild_pending_new_v1", "jp_rebuild_word_inventory_v1",
    "jp_new_word_sources_v1", "jp_daily_new_actual_v1", "jp_new_word_learning_log_v1", "jp_rebuild_sessions_v1",
    "jp_grammar_mastery_srs_v4", "jp_grammar_mastery_daily_v3", "jp_grammar_mastery_srs_v3",
    "jp_conjugation_concept_srs_v2", "jp_grammar_mastery_srs_v4_migration_archive", "jp_word_alias_archive_v1",
    "jp_mock_history_v1", "jp_mock_report_v1", "jp_readability_v1", "jp_last_backup_v1", "jp_kanji_wrong_reasons_v1",
    "jp_mastered_word_check_v1", "jp_practice_question_history_v1", "jp_home_optional_open_v1", "jp_study_garden_v1",
    "jp_issue_marks_v1", "jp_weak_focus_v1", "jp_writing_daily_v1", "jp_writing_practice_v2",
    "jp_writing_wrong_session_v1", "jp_transfer_learning_v1", "jp_feature_visibility_v1", "jp_kanji_reading_v1",
    "jp_kanji_bridge_v1", "jp_kanji_vocab_relearn_v1", "jp_personal_review_list_v1", "jp_learning_scope_v1",
    "jp_fixed_exam_plan_v1", "jp_extra_exam_plan_v1", "jp_evening_errors_v1", "jp_today_wrong_practice_v1",
    "jp_car_listening_checkpoint_v1", "jp_exam_practice_v1", "jp_furigana_modes_v1",
    "jp_learning_progress_counter_v1", "jp_ui_sections_v1",
  ]);
  window.IROHA_BACKUP_JSON_KEYS = BACKUP_JSON_KEYS;

  const validationStages = new Map();
  /** Extra snapshot checks registered by the owners of a key (old IROHA_BACKUP_VALIDATION). */
  window.IROHA_BACKUP_VALIDATION = Object.freeze({
    add(name, validate) {
      if (validationStages.has(name) || typeof validate !== "function")
        throw new Error("백업 검증 단계 등록을 확인해 주세요.");
      validationStages.set(name, validate);
    },
    names: () => [...validationStages.keys()],
  });

  const isPlainObject = (v) => !!v && typeof v === "object" && !Array.isArray(v);
  const fail = (message) => {
    throw new Error(message);
  };

  /** Checks one JSON member value (old BackupManager.validateStorageSnapshot rules). */
  function checkJSONValue(key, value) {
    if (key === "jp_srs_v6" || key === "jp_skill_v1") {
      const srs = key === "jp_srs_v6";
      if (!isPlainObject(value)) fail(srs ? "SRS 저장 구조가 올바르지 않습니다." : "숙련도 저장 구조가 올바르지 않습니다.");
      const rows = Object.entries(value);
      if (rows.length > 2e4 || rows.some(([k, v]) => !k || !isPlainObject(v)))
        fail(srs ? "SRS 학습 기록이 손상되었습니다." : "숙련도 기록이 손상되었습니다.");
    }
    if (key === "jp_wrongnote" && (!value || typeof value !== "object" || !Array.isArray(value.items) || value.items.length > 1e4))
      fail("오답 기록 저장 구조가 올바르지 않습니다.");
    if (["jp_growth_v1", "jp_study_days_v1", "jp_weak_escape_v1", "jp_recent_served_v2"].includes(key) && !Array.isArray(value))
      fail(`목록형 저장 구조가 올바르지 않습니다: ${key}`);
    if (key === "jp_active_ch" && !Array.isArray(value)) fail("학습 범위 저장 구조가 올바르지 않습니다.");
    if (key === "jp_content_inventory_v1" && (!value || typeof value !== "object" || !Array.isArray(value.keys) || value.keys.length > 1e4))
      fail("콘텐츠 기준선 저장 구조가 올바르지 않습니다.");
    if (key === "jp_fresh_content_batches_v1" && (!value || typeof value !== "object" || !Array.isArray(value.batches) || value.batches.length > 64))
      fail("신규 수업 복습 저장 구조가 올바르지 않습니다.");
  }

  /** Returns the jp_* entries of a snapshot after checks; throws a Korean message when invalid. */
  function validateSnapshot(snapshot, options = {}) {
    const allowEmpty = !!options.allowEmpty;
    if (!isPlainObject(snapshot)) fail("학습 기록의 형식이 올바르지 않습니다.");
    const entries = Object.entries(snapshot);
    if (entries.length > 500) fail("학습 기록 항목 수가 비정상적으로 많습니다.");
    const checked = {};
    let size = 0;
    for (const [key, value] of entries) {
      if (typeof key !== "string" || !key.startsWith("jp_") || key.startsWith("jp_restore_probe_")) continue;
      if (typeof value !== "string") fail(`저장 항목 형식 오류: ${key}`);
      if (value.length > 5242880) fail(`저장 항목이 너무 큽니다: ${key}`);
      size += key.length + value.length;
      if (size > 12582912) fail("학습 기록 크기가 허용 범위를 초과했습니다.");
      if (BACKUP_JSON_KEYS.has(key) && value.trim()) {
        let parsed;
        try {
          parsed = JSON.parse(value);
        } catch {
          fail(`손상된 JSON 저장 항목: ${key}`);
        }
        checkJSONValue(key, parsed);
      }
      checked[key] = value;
    }
    if (!allowEmpty && !Object.keys(checked).length) fail("학습 기록이 비어 있습니다.");
    for (const validate of validationStages.values()) validate(checked, options);
    return checked;
  }

  /** {key: value} of every jp_* record, read through IROHA_STORAGE (staged and recovery values win). */
  function captureSnapshot() {
    const snapshot = {};
    try {
      for (let i = 0; i < session().length; i++) {
        const key = session().key(i);
        if (!key || !key.startsWith("jp_")) continue;
        const value = storage.getItem(key);
        if (value !== null) snapshot[key] = value;
      }
    } catch {
      throw new Error("학습 기록을 읽지 못했어요. 다시 시도해 주세요.");
    }
    return snapshot;
  }

  window.Iroha = window.Iroha || {};
  window.Iroha.store = Object.freeze({
    REVISION_KEY,
    storage,
    startup: window.IROHA_STARTUP_RECORDS,
    get,
    set,
    remove,
    parseJSON,
    getJSON,
    setJSON,
    commit,
    backup: Object.freeze({
      jsonKeys: BACKUP_JSON_KEYS,
      addValidation: window.IROHA_BACKUP_VALIDATION.add,
      captureSnapshot,
      validateSnapshot,
    }),
  });
})();
