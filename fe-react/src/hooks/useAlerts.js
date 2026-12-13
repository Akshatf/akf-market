import { useCallback, useEffect, useState } from "react";
import { del, get, patch, post } from "../lib/api";

// The periodic + threshold lists are shown in two places (Watchlist sidebar and the
// Alerts page), so they are loaded once here and shared rather than fetched twice.
// enabled=false (signed out) skips loading: the alert endpoints need a user.
export function useAlerts(setMsg, enabled = true) {
  const [periodic, setPeriodic] = useState([]);
  const [threshold, setThreshold] = useState([]);

  const setters = { periodic: setPeriodic, threshold: setThreshold };

  const load = useCallback(async (kind) => {
    try {
      const items = await get(`/api/${kind}`);
      setters[kind](Array.isArray(items) ? items : []);
    } catch (err) {
      setMsg?.(`Couldn't load ${kind}: ${err.message}`, true);
    }
    // setters is rebuilt each render but its identity does not matter here.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [setMsg]);

  const loadAll = useCallback(() => {
    load("periodic");
    load("threshold");
  }, [load]);

  useEffect(() => {
    if (enabled) loadAll();
  }, [loadAll, enabled]);

  const add = useCallback(
    async (kind, symbol, value, opts = {}) => {
      const body =
        kind === "periodic"
          ? { symbol, interval_minutes: Math.round(value) }
          : { symbol, threshold_percent: value };
      if (opts.skipValidation) body.skip_validation = true;
      if (kind === "periodic" && opts.targetPrice) {
        body.target_price = opts.targetPrice;
        body.target_direction = opts.targetDirection || "above";
      }
      try {
        await post(`/api/${kind}`, body);
        setMsg?.(`${symbol} added.`);
        await load(kind);
        return true;
      } catch (err) {
        setMsg?.(err.message || "Failed.", true);
        return false;
      }
    },
    [load, setMsg]
  );

  const update = useCallback(
    async (kind, id, value) => {
      // A plain number is the interval/threshold; an object is a full PATCH body (price target edits).
      const body =
        typeof value === "object"
          ? value
          : kind === "periodic"
            ? { interval_minutes: value }
            : { threshold_percent: value };
      try {
        await patch(`/api/${kind}/${id}`, body);
        await load(kind);
        return true;
      } catch {
        return false;
      }
    },
    [load]
  );

  const remove = useCallback(
    async (kind, id) => {
      try {
        await del(`/api/${kind}/${id}`);
        await load(kind);
      } catch (err) {
        setMsg?.(err.message || "Couldn't remove.", true);
      }
    },
    [load, setMsg]
  );

  return { periodic, threshold, total: periodic.length + threshold.length, loadAll, add, update, remove };
}
