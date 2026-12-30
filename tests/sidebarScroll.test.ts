import { describe, expect, it } from "vitest";
import {
  chooseSidebarScrollBehavior,
  computeContainerScrollTopForItem,
} from "../src/lib/sidebarScroll";

describe("sidebarScroll", () => {
  it("returns null when the active thumbnail is already comfortably visible", () => {
    expect(
      computeContainerScrollTopForItem({
        containerScrollTop: 200,
        containerHeight: 600,
        containerScrollHeight: 4000,
        itemTopInContainer: 260,
        itemHeight: 180,
      })
    ).toBeNull();
  });

  it("returns null when the container does not overflow vertically", () => {
    expect(
      computeContainerScrollTopForItem({
        containerScrollTop: 0,
        containerHeight: 800,
        containerScrollHeight: 700,
        itemTopInContainer: 100,
        itemHeight: 180,
      })
    ).toBeNull();
  });

  it("centers thumbnails below or above the viewport and clamps at bounds", () => {
    // Scrolling down a big package
    expect(
      computeContainerScrollTopForItem({
        containerScrollTop: 0,
        containerHeight: 600,
        containerScrollHeight: 5000,
        itemTopInContainer: 2200,
        itemHeight: 200,
      })
    ).toBe(2000);

    // Near the top clamps to 0
    expect(
      computeContainerScrollTopForItem({
        containerScrollTop: 500,
        containerHeight: 600,
        containerScrollHeight: 5000,
        itemTopInContainer: 40,
        itemHeight: 180,
      })
    ).toBe(0);

    // Near the bottom clamps to scrollHeight - height
    expect(
      computeContainerScrollTopForItem({
        containerScrollTop: 1000,
        containerHeight: 600,
        containerScrollHeight: 5000,
        itemTopInContainer: 4820,
        itemHeight: 180,
      })
    ).toBe(4400);
  });

  it("uses instant scroll during rapid paging or large jumps, smooth otherwise", () => {
    expect(chooseSidebarScrollBehavior(180, 600, 120)).toBe("auto");
    expect(chooseSidebarScrollBehavior(1600, 600, 800)).toBe("auto");
    expect(chooseSidebarScrollBehavior(260, 600, 600)).toBe("smooth");
  });
});
