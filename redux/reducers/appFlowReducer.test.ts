import reducer from "./appFlowReducer";

describe("startup", () => {
  it("opens directly in the HOME phase (no splash/onboarding/video chain)", () => {
    expect(reducer(undefined, { type: "@@init" }).phase).toBe("HOME");
  });
});
