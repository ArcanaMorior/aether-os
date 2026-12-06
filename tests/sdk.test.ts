import { describe, expect, it } from "vitest";
import { AETHER_SDK_VERSION, defineApp, defineCommand, defineTheme } from "../src/sdk";

const okApp = {
  id: "demo-app",
  name: "Demo",
  tagline: "A demo",
  glyph: "spark" as const,
  load: async () => ({ mount: () => () => undefined }),
};

describe("defineApp", () => {
  it("accepts a valid lazy definition and fills keywords", () => {
    const app = defineApp(okApp);
    expect(app.id).toBe("demo-app");
    expect(app.keywords).toEqual([]);
    expect(app.load).toBe(okApp.load);
    expect(AETHER_SDK_VERSION).toMatch(/^\d+\.\d+/);
  });

  it("rejects bad ids, empty names and missing loaders", () => {
    expect(() => defineApp({ ...okApp, id: "Demo App" })).toThrow(/invalid app id/);
    expect(() => defineApp({ ...okApp, id: "x" })).toThrow(/invalid app id/);
    expect(() => defineApp({ ...okApp, name: "  " })).toThrow(/needs a name/);
    expect(() =>
      defineApp({ ...okApp, load: undefined as unknown as typeof okApp.load }),
    ).toThrow(/load function/);
  });
});

describe("defineCommand", () => {
  it("defaults to the extension group and a stable priority", () => {
    const command = defineCommand({ id: "run", title: "Run", run: () => undefined });
    expect(command.group).toBe("Extensions");
    expect(command.priority).toBe(30);
  });

  it("requires an id and title", () => {
    expect(() => defineCommand({ id: "", title: "X", run: () => undefined })).toThrow();
    expect(() => defineCommand({ id: "x", title: " ", run: () => undefined })).toThrow();
  });
});

describe("defineTheme", () => {
  it("accepts known tokens only", () => {
    const pack = defineTheme({
      id: "test-theme",
      label: "Test",
      description: "Test",
      dark: { "--bg": "#000000" },
      light: { "--bg": "#ffffff" },
    });
    expect(pack.id).toBe("test-theme");
    expect(() =>
      defineTheme({
        ...pack,
        dark: { "--unknown": "#000" } as unknown as typeof pack.dark,
      }),
    ).toThrow(/unknown token/);
  });
});
