import { changePct1d, zScore1y } from "../../src/web/stats";

describe("zScore1y", () => {
  it("is null with fewer than 30 points or a flat series", () => {
    expect(zScore1y(Array(29).fill(1).map((x, i) => x + i))).toBeNull();
    expect(zScore1y(Array(60).fill(5))).toBeNull();
  });

  it("scores the last point against the window mean and population std", () => {
    const prices = [...Array(30).keys()].map((i) => (i % 2 ? 11 : 9)); // mean 10, std 1, last 11
    expect(zScore1y(prices)).toBeCloseTo(1);
  });

  it("only looks at the last 252 points", () => {
    const old = Array(300).fill(1000);
    const recent = [...Array(252).keys()].map((i) => (i % 2 ? 11 : 9));
    expect(zScore1y([...old, ...recent])).toBeCloseTo(1);
  });
});

describe("changePct1d", () => {
  it("is the percent move from the previous point", () => {
    expect(changePct1d([100, 105])).toBeCloseTo(5);
    expect(changePct1d([100, 90])).toBeCloseTo(-10);
  });

  it("is null with one point or a zero previous price", () => {
    expect(changePct1d([1])).toBeNull();
    expect(changePct1d([0, 1])).toBeNull();
  });
});
