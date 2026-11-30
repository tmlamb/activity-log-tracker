import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  formatDate,
  formatDayAndTime,
  formatDayRange,
  formatNumericDay,
  formatTime,
} from "./locale-format";

const device = vi.hoisted(
  (): { regionCode: string | null; uses24hourClock: boolean | null } => ({
    regionCode: "US",
    uses24hourClock: false,
  }),
);
vi.mock("expo-localization", () => ({
  getLocales: () => [{ regionCode: device.regionCode }],
  getCalendars: () => [{ uses24hourClock: device.uses24hourClock }],
}));

// Some runtimes separate the time and day period with a narrow no-break space.
const plain = (text: string) =>
  text.replace(new RegExp("[\\u202f\\u00a0]", "g"), " ");
const evening = new Date(2026, 10, 28, 21, 41);

beforeEach(() => {
  device.regionCode = "US";
  device.uses24hourClock = false;
});

describe("locale formats", () => {
  it("uses US formats with a 12-hour clock", () => {
    expect(formatDate(evening)).toBe("Nov 28, 2026");
    expect(plain(formatTime(evening))).toBe("9:41 PM");
    expect(plain(formatDayAndTime(evening))).toBe("Nov 28, 9:41 PM");
    expect(formatNumericDay(evening)).toBe("11/28");
  });

  it("follows the device's 24-hour setting whatever the region", () => {
    device.uses24hourClock = true;
    expect(formatTime(evening)).toBe("21:41");
    expect(formatDayAndTime(evening)).toBe("Nov 28, 21:41");
    device.regionCode = "GB";
    device.uses24hourClock = false;
    expect(plain(formatTime(evening)).toLowerCase()).toBe("9:41 pm");
  });

  it("orders dates as the region does, in English", () => {
    device.regionCode = "GB";
    device.uses24hourClock = true;
    expect(formatDate(evening)).toBe("28 Nov 2026");
    expect(formatDayAndTime(evening)).toBe("28 Nov, 21:41");
    expect(formatNumericDay(evening)).toBe("28/11");
  });

  it("names a shared month once in a range of days", () => {
    const range = () => [
      formatDayRange(new Date(2026, 10, 2), new Date(2026, 10, 8)),
      formatDayRange(new Date(2026, 10, 30), new Date(2026, 11, 6)),
    ];
    expect(range()).toEqual(["Nov 2-8", "Nov 30-Dec 6"]);
    device.regionCode = "GB";
    expect(range()).toEqual(["2-8 Nov", "30 Nov-6 Dec"]);
  });

  it("falls back to US formats when the region is unknown or invalid", () => {
    device.regionCode = null;
    device.uses24hourClock = null;
    expect(formatDate(evening)).toBe("Nov 28, 2026");
    device.regionCode = "not a region";
    expect(formatDate(evening)).toBe("Nov 28, 2026");
  });
});
