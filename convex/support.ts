import { ConvexError, v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { mutation, query, type MutationCtx } from "./_generated/server";
import { isIsoDate, isoDate, mondayOf, monthBounds, weekdayIndex } from "./dates";
import { displayName, getUser, requireEditor } from "./lib";

const ROTATION_ANCHOR = "2026-01-05";

function utcDay(date: string) {
  const [year, month, day] = date.split("-").map(Number);
  return Date.UTC(year ?? 0, (month ?? 1) - 1, day ?? 1);
}

export function rotationIsBrian(date: string) {
  const weeks = Math.round((utcDay(mondayOf(date)) - utcDay(ROTATION_ANCHOR)) / 86_400_000 / 7);
  return ((weeks % 2) + 2) % 2 === 0;
}

function pair(users: Doc<"users">[]) {
  const active = users.filter((user) => user.active !== false && user.role !== "viewer");
  const brian = active.find((user) => displayName(user).toLocaleLowerCase("es").includes("brian")) ?? null;
  const agus =
    active.find((user) => user._id !== brian?._id && /agus/i.test(displayName(user))) ?? null;
  return { brian, agus };
}

function personOf(id: Id<"users">, brian: Doc<"users">, agus: Doc<"users">) {
  if (id === brian._id) return { userId: brian._id, name: "Brian", fullName: displayName(brian) };
  return { userId: agus._id, name: "Agus", fullName: displayName(agus) };
}

async function loadPair(ctx: MutationCtx) {
  const users = await ctx.db.query("users").collect();
  const found = pair(users);
  if (!found.brian || !found.agus) {
    throw new ConvexError("No encontré a Brian y a Agus en el equipo.");
  }
  return { brian: found.brian, agus: found.agus };
}

async function saveDay(
  ctx: MutationCtx,
  date: string,
  userId: Id<"users">,
  brian: Doc<"users">,
  agus: Doc<"users">,
) {
  const existing = await ctx.db
    .query("supportShifts")
    .withIndex("by_date", (q) => q.eq("date", date))
    .unique();
  const fallback = rotationIsBrian(date) ? brian._id : agus._id;
  if (userId === fallback) {
    if (existing) await ctx.db.delete(existing._id);
    return;
  }
  if (existing) {
    if (existing.userId !== userId) await ctx.db.patch(existing._id, { userId });
    return;
  }
  await ctx.db.insert("supportShifts", { date, userId });
}

export const month = query({
  args: { year: v.number(), month: v.number() },
  handler: async (ctx, args) => {
    const me = await getUser(ctx);
    if (!me || me.active === false) return null;
    const { start, end, last } = monthBounds(args.year, args.month);
    const users = await ctx.db.query("users").collect();
    const { brian, agus } = pair(users);
    const holidays = await ctx.db.query("holidays").collect();
    const holidayNames = new Map<string, string>();
    for (const holiday of holidays) {
      if (holiday.country === "AR" && holiday.date >= start && holiday.date <= end) {
        holidayNames.set(holiday.date, holiday.name);
      }
    }
    const shifts = await ctx.db
      .query("supportShifts")
      .withIndex("by_date", (q) => q.gte("date", start).lte("date", end))
      .collect();
    const shiftByDate = new Map(shifts.map((shift) => [shift.date, shift.userId]));

    const days = Array.from({ length: last }, (_, index) => {
      const day = index + 1;
      const date = isoDate(args.year, args.month, day);
      const dow = weekdayIndex(args.year, args.month, day);
      const weekend = dow === 0 || dow === 6;
      let person: { userId: Id<"users">; name: string; fullName: string } | null = null;
      let changed = false;
      if (brian && agus) {
        const override = shiftByDate.get(date);
        const userId = override ?? (rotationIsBrian(date) ? brian._id : agus._id);
        person = personOf(userId, brian, agus);
        changed = override !== undefined && override !== (rotationIsBrian(date) ? brian._id : agus._id);
      }
      return {
        day,
        date,
        dow,
        weekend,
        holiday: holidayNames.get(date) ?? null,
        userId: person?.userId ?? null,
        name: person?.name ?? null,
        fullName: person?.fullName ?? null,
        changed,
      };
    });

    return {
      brian: brian ? { _id: brian._id, name: "Brian", fullName: displayName(brian) } : null,
      agus: agus ? { _id: agus._id, name: "Agus", fullName: displayName(agus) } : null,
      days,
    };
  },
});

export const assign = mutation({
  args: { date: v.string(), userId: v.id("users") },
  handler: async (ctx, args) => {
    await requireEditor(ctx);
    if (!isIsoDate(args.date)) throw new ConvexError("Esa fecha no es válida.");
    const { brian, agus } = await loadPair(ctx);
    if (args.userId !== brian._id && args.userId !== agus._id) {
      throw new ConvexError("El soporte es entre Brian y Agus.");
    }
    await saveDay(ctx, args.date, args.userId, brian, agus);
  },
});

export const assignWeek = mutation({
  args: { monday: v.string(), userId: v.id("users") },
  handler: async (ctx, args) => {
    await requireEditor(ctx);
    if (!isIsoDate(args.monday) || mondayOf(args.monday) !== args.monday) {
      throw new ConvexError("La semana tiene que empezar un lunes.");
    }
    const { brian, agus } = await loadPair(ctx);
    if (args.userId !== brian._id && args.userId !== agus._id) {
      throw new ConvexError("El soporte es entre Brian y Agus.");
    }
    const [year, month, day] = args.monday.split("-").map(Number);
    for (let offset = 0; offset < 5; offset += 1) {
      const cursor = new Date(Date.UTC(year ?? 0, (month ?? 1) - 1, (day ?? 1) + offset));
      const date = isoDate(cursor.getUTCFullYear(), cursor.getUTCMonth() + 1, cursor.getUTCDate());
      await saveDay(ctx, date, args.userId, brian, agus);
    }
  },
});
