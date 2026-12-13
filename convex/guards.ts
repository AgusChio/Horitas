import { ConvexError, v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { mutation, query, type MutationCtx } from "./_generated/server";
import { eachDate, isIsoDate, isoDate, mondayOf, monthBounds, weekdayIndex } from "./dates";
import { displayName, getUser, requireEditor } from "./lib";

function plusDays(date: string, days: number) {
  const [year, month, day] = date.split("-").map(Number);
  const cursor = new Date(Date.UTC(year ?? 0, (month ?? 1) - 1, (day ?? 1) + days));
  return isoDate(cursor.getUTCFullYear(), cursor.getUTCMonth() + 1, cursor.getUTCDate());
}

function canGuard(user: Doc<"users"> | null) {
  return user !== null && user.active !== false && user.role !== "viewer";
}

async function shiftOn(ctx: MutationCtx, date: string) {
  return await ctx.db
    .query("guardShifts")
    .withIndex("by_date", (q) => q.eq("date", date))
    .unique();
}

async function saveDay(ctx: MutationCtx, date: string, userId: Id<"users"> | null) {
  const existing = await shiftOn(ctx, date);
  if (!userId) {
    if (existing) await ctx.db.delete(existing._id);
    return;
  }
  if (!existing) {
    await ctx.db.insert("guardShifts", { date, userId, called: false });
    return;
  }
  if (existing.userId !== userId) {
    await ctx.db.patch(existing._id, { userId, called: false, hours: undefined, note: undefined });
  }
}

async function guardPerson(ctx: MutationCtx, userId: Id<"users"> | null) {
  if (!userId) return;
  if (!canGuard(await ctx.db.get(userId))) {
    throw new ConvexError("Esa persona no puede tomar guardias.");
  }
}

export const month = query({
  args: { year: v.number(), month: v.number() },
  handler: async (ctx, args) => {
    const me = await getUser(ctx);
    if (!me || me.active === false) return null;
    const { start, end, last } = monthBounds(args.year, args.month);
    const firstMonday = mondayOf(start);
    const lastSunday = plusDays(mondayOf(end), 6);

    const users = await ctx.db.query("users").collect();
    const nameOf = new Map(users.map((user) => [user._id as string, displayName(user)]));
    const people = users
      .filter((user) => canGuard(user))
      .map((user) => ({ _id: user._id, name: displayName(user) }))
      .sort((a, b) => a.name.localeCompare(b.name, "es"));

    const holidays = await ctx.db
      .query("holidays")
      .withIndex("by_country_date", (q) => q.eq("country", "AR").gte("date", start).lte("date", end))
      .collect();
    const holidayNames = new Map(holidays.map((holiday) => [holiday.date, holiday.name]));

    const shifts = await ctx.db
      .query("guardShifts")
      .withIndex("by_date", (q) => q.gte("date", firstMonday).lte("date", lastSunday))
      .collect();
    const shiftByDate = new Map(shifts.map((shift) => [shift.date, shift]));

    const days = Array.from({ length: last }, (_, index) => {
      const day = index + 1;
      const date = isoDate(args.year, args.month, day);
      const dow = weekdayIndex(args.year, args.month, day);
      const shift = shiftByDate.get(date);
      return {
        day,
        date,
        dow,
        weekend: dow === 0 || dow === 6,
        holiday: holidayNames.get(date) ?? null,
        userId: shift?.userId ?? null,
        name: shift ? (nameOf.get(shift.userId) ?? "Sin nombre") : null,
        called: shift?.called ?? false,
        hours: shift?.called ? (shift.hours ?? 0) : 0,
        note: shift?.note ?? null,
      };
    });

    const weeks: {
      monday: string;
      sunday: string;
      userId: Id<"users"> | null;
      assigned: number;
      calls: number;
    }[] = [];
    for (let monday = firstMonday; monday <= lastSunday; monday = plusDays(monday, 7)) {
      const sunday = plusDays(monday, 6);
      const found = eachDate(monday, sunday).flatMap((date) => shiftByDate.get(date) ?? []);
      const ids = new Set(found.map((shift) => shift.userId));
      weeks.push({
        monday,
        sunday,
        userId: found.length === 7 && ids.size === 1 ? (found[0]?.userId ?? null) : null,
        assigned: found.length,
        calls: found.filter((shift) => shift.called).length,
      });
    }

    const totals = new Map<string, { userId: Id<"users">; name: string; days: number; calls: number; hours: number }>();
    for (const day of days) {
      if (!day.userId || !day.name) continue;
      const total = totals.get(day.userId) ?? { userId: day.userId, name: day.name, days: 0, calls: 0, hours: 0 };
      total.days += 1;
      if (day.called) {
        total.calls += 1;
        total.hours += day.hours;
      }
      totals.set(day.userId, total);
    }

    return {
      people,
      days,
      weeks,
      summary: [...totals.values()].sort((a, b) => a.name.localeCompare(b.name, "es")),
    };
  },
});

export const assign = mutation({
  args: { date: v.string(), userId: v.union(v.id("users"), v.null()) },
  handler: async (ctx, args) => {
    await requireEditor(ctx);
    if (!isIsoDate(args.date)) throw new ConvexError("Esa fecha no es válida.");
    await guardPerson(ctx, args.userId);
    await saveDay(ctx, args.date, args.userId);
  },
});

export const assignWeek = mutation({
  args: { monday: v.string(), userId: v.union(v.id("users"), v.null()) },
  handler: async (ctx, args) => {
    await requireEditor(ctx);
    if (!isIsoDate(args.monday) || mondayOf(args.monday) !== args.monday) {
      throw new ConvexError("La semana tiene que empezar un lunes.");
    }
    await guardPerson(ctx, args.userId);
    for (const date of eachDate(args.monday, plusDays(args.monday, 6))) {
      await saveDay(ctx, date, args.userId);
    }
  },
});

export const setCall = mutation({
  args: {
    date: v.string(),
    called: v.boolean(),
    hours: v.number(),
    note: v.string(),
  },
  handler: async (ctx, args) => {
    await requireEditor(ctx);
    if (!isIsoDate(args.date)) throw new ConvexError("Esa fecha no es válida.");
    const shift = await shiftOn(ctx, args.date);
    if (!shift) throw new ConvexError("Ese día no tiene a nadie de guardia.");
    if (!args.called) {
      await ctx.db.patch(shift._id, { called: false, hours: undefined, note: undefined });
      return;
    }
    if (!Number.isFinite(args.hours) || args.hours <= 0 || args.hours > 24) {
      throw new ConvexError("Poné cuántas horas trabajó, entre 0 y 24.");
    }
    const note = args.note.trim().replace(/\s+/g, " ").slice(0, 200);
    await ctx.db.patch(shift._id, {
      called: true,
      hours: Math.round(args.hours * 100) / 100,
      note: note || undefined,
    });
  },
});
