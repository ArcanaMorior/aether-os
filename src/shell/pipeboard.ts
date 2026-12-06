import type { Kernel } from "@/kernel/kernel";
import { pipeKindLabel } from "@/kernel/pipes";
import type { PipePort, PipeState } from "@/shared/types";
import { debounce, formatRelative } from "@/shared/util";
import { clear, el } from "@/design/dom";
import { icon } from "@/design/icons";
import { closeModal, openModal } from "@/design/platform";
import { t } from "@/shared/i18n";

const DIALOG_CLASS = "pipeboard-dialog";

/**
 * Lightweight connection board: pick an output, then an input. Links route
 * values synchronously through the kernel, so the target module updates while
 * the source is still being edited.
 */
export function openPipeboard(kernel: Kernel): void {
  const existing = document.querySelector<HTMLDialogElement>(`.${DIALOG_CLASS}`);
  if (existing) closeModal(existing);

  let selectedOutput: string | null = null;

  const status = el("p", { className: "pipeboard-status" });
  const recipesEl = el("div", { className: "pipe-recipes" });
  const rulesEl = el("div", { className: "pipe-rules" });
  const outputsEl = el("div", {
    className: "pipe-ports",
    attrs: { role: "group", "aria-label": t("Available outputs") },
  });
  const inputsEl = el("div", {
    className: "pipe-ports",
    attrs: { role: "group", "aria-label": t("Available inputs") },
  });
  const linksEl = el("div", { className: "pipe-links" });
  const countEl = el("span", { className: "pipeboard-count mono", text: t("0 links") });

  const closeBtn = el("button", {
    className: "icon-btn",
    html: icon("close", 16),
    attrs: { type: "button", "aria-label": t("Close pipeboard") },
  });

  const apply = (): void => {
    if (!selectedOutput) {
      status.textContent = "Select an output on the left, then an input on the right.";
      return;
    }
    const state = kernel.pipes.getState();
    const port = state.outputs.find((item) => item.key === selectedOutput);
    status.textContent = port
      ? t("Source armed: {app} · {port}. Pick a target.", { app: port.appName, port: port.name })
      : "Source is no longer available.";
  };

  const render = (): void => {
    const state = kernel.pipes.getState();
    clear(outputsEl);
    clear(inputsEl);
    clear(linksEl);
    countEl.textContent =
      state.links.length === 1
        ? t("{count} link", { count: state.links.length })
        : t("{count} links", { count: state.links.length });

    if (!selectedOutput && state.outputs.length > 0) {
      status.textContent = "Select an output on the left, then an input on the right.";
    }
    apply();

    if (state.outputs.length === 0) {
      outputsEl.append(
        emptyPort("No live outputs", "Open a source module to expose one."),
      );
    } else {
      for (const port of state.outputs) {
        outputsEl.append(
          outputCard(port, kernel, selectedOutput === port.key, () => {
            selectedOutput = selectedOutput === port.key ? null : port.key;
            render();
          }),
        );
      }
    }

    if (state.inputs.length === 0) {
      inputsEl.append(emptyPort("No live inputs", "Open a target module to receive values."));
    } else {
      for (const port of state.inputs) {
        inputsEl.append(
          inputCard(port, kernel, !selectedOutput, () => {
            if (!selectedOutput) {
              status.textContent = "Choose an output first, then this input.";
              return;
            }
            const outcome = kernel.pipes.connect(selectedOutput, port.key);
            if (typeof outcome === "string") kernel.notify(outcome, "warn");
            else {
              kernel.notify(t("Linked {app} · {port}", { app: port.appName, port: port.name }), "success");
              render();
            }
          }),
        );
      }
    }

    if (state.links.length === 0) {
      linksEl.append(
        el("p", {
          className: "pipe-links-empty faint",
          text: t("No links yet. A link is live: change the source and the target reacts immediately."),
        }),
      );
    } else {
      for (const link of state.links) {
        const from = state.outputs.find((port) => port.key === link.from);
        const to = state.inputs.find((port) => port.key === link.to);
        const row = el("div", { className: "pipe-link" }, [
          el("span", { className: "pipe-link-dot", attrs: { "aria-hidden": "true" } }),
          el("div", { className: "pipe-link-route" }, [
            el("span", { className: "pipe-link-side", text: from ? `${from.appName} · ${from.name}` : link.from }),
            el("span", { className: "pipe-link-arrow", text: "→" }),
            el("span", { className: "pipe-link-side", text: to ? `${to.appName} · ${to.name}` : link.to }),
          ]),
          el("span", { className: "pipe-link-preview mono truncate", text: link.lastPreview || "waiting for data" }),
          el("input", {
            className: "input pipe-link-ops mono",
            attrs: {
              type: "text",
              value: link.transform,
              placeholder: "ops: first:3 | grep:todo",
              "aria-label": t("Operators for this link"),
              spellcheck: "false",
              autocomplete: "off",
              "data-role": "pipe-ops",
            },
          }),
          el("span", { className: "pipe-link-time mono", text: link.lastAt ? formatRelative(link.lastAt) : "—" }),
        ]);
        const opsInput = row.querySelector<HTMLInputElement>('[data-role="pipe-ops"]');
        opsInput?.addEventListener("change", () => {
          const error = kernel.pipes.setTransform(link.id, opsInput.value);
          if (error) {
            kernel.notify(t("Operators refused: {error}", { error }), "warn");
            opsInput.value = link.transform;
            return;
          }
          kernel.notify(
            opsInput.value.trim()
              ? t("Operators: {ops}", { ops: opsInput.value.trim() })
              : t("Operators cleared."),
            "success",
          );
        });

        const saveRecipe = el("button", {
          className: "icon-btn pipe-link-save",
          html: icon("save", 13),
          attrs: { type: "button", title: t("Save as recipe"), "aria-label": t("Save as recipe") },
        });
        saveRecipe.addEventListener("click", () => {
          const saved = kernel.recipes.save({
            from: link.from,
            to: link.to,
            transform: link.transform,
          });
          if (typeof saved === "string") {
            kernel.notify(t("Recipe refused: {error}", { error: saved }), "warn");
            return;
          }
          kernel.notify(t("Recipe saved: {name}", { name: saved.name }), "success");
          // Only the recipe list changed: rebuilding the link rows here would
          // detach the button the user just pressed.
          renderRecipes();
        });

        const remove = el("button", {
          className: "icon-btn pipe-link-remove",
          html: icon("close", 13),
          attrs: {
            type: "button",
            "aria-label": t("Disconnect {name}", { name: from?.name ?? t("link") }),
          },
        });
        remove.addEventListener("click", () => {
          kernel.pipes.disconnect(link.id);
          kernel.notify(t("Link disconnected."), "info");
        });
        row.append(saveRecipe, remove);
        linksEl.append(row);
      }
    }

    renderRecipes();
    renderRules();
  };

  const renderRules = (): void => {
    clear(rulesEl);
    const rules = kernel.rules.list();

    // Create form: one trigger, one action, no scripting language to learn.
    const whenPath = el("input", {
      className: "input",
      attrs: { placeholder: "/notes/**", "aria-label": t("When a path matches"), "data-role": "rule-path", spellcheck: "false" },
    });
    const contains = el("input", {
      className: "input",
      attrs: { placeholder: t("contains…"), "aria-label": t("When the text contains"), "data-role": "rule-contains", spellcheck: "false" },
    });
    const actionKind = el("select", {
      className: "input",
      attrs: { "aria-label": t("Action"), "data-role": "rule-action" },
    });
    for (const [value, label] of [
      ["append", t("Append to a file")],
      ["notify", t("Notify")],
      ["run-recipe", t("Run a recipe")],
    ] as const) {
      const option = el("option", { text: label });
      option.value = value;
      actionKind.append(option);
    }
    const target = el("input", {
      className: "input",
      attrs: { placeholder: "/notes/Inbox.md", "aria-label": t("Target"), "data-role": "rule-target", spellcheck: "false" },
    });
    const template = el("input", {
      className: "input",
      attrs: {
        placeholder: "- {text}",
        "aria-label": t("What to write"),
        "data-role": "rule-template",
        spellcheck: "false",
      },
    });
    const add = el("button", {
      className: "btn btn--sm",
      html: `${icon("plus", 12)}<span>${t("Add rule")}</span>`,
      attrs: { type: "button", "data-role": "rule-add" },
    });

    add.addEventListener("click", () => {
      const kind = actionKind.value as "append" | "notify" | "run-recipe";
      const action =
        kind === "append"
          ? { kind, path: target.value.trim(), template: template.value.trim() }
          : kind === "notify"
            ? { kind, template: template.value.trim() }
            : { kind, recipe: target.value.trim() };
      const saved = kernel.rules.save({
        when: {
          on: "fs:change",
          change: "update",
          path: whenPath.value.trim() || "/**",
          contains: contains.value.trim(),
        },
        actions: [action],
      });
      if (typeof saved === "string") {
        kernel.notify(t("Rule refused: {error}", { error: saved }), "warn");
        return;
      }
      kernel.notify(t("Rule added: {name}", { name: saved.name }), "success");
      renderRules();
    });

    rulesEl.append(
      el("div", { className: "rule-form" }, [whenPath, contains, actionKind, target, template, add]),
    );

    if (rules.length === 0) {
      rulesEl.append(
        el("p", {
          className: "pipe-links-empty faint",
          text: t("No rules yet. A rule watches the workspace and acts when its condition matches."),
        }),
      );
      return;
    }

    for (const rule of rules) {
      const toggle = el("button", {
        className: "icon-btn",
        html: icon(rule.enabled ? "bolt" : "dot", 13),
        attrs: {
          type: "button",
          "aria-pressed": String(rule.enabled),
          title: rule.enabled ? t("Disable") : t("Enable"),
          "data-role": "rule-toggle",
        },
      });
      toggle.addEventListener("click", () => {
        kernel.rules.setEnabled(rule.id, !rule.enabled);
        renderRules();
      });
      const remove = el("button", {
        className: "icon-btn",
        html: icon("trash", 13),
        attrs: { type: "button", "aria-label": t("Delete rule {name}", { name: rule.name }) },
      });
      remove.addEventListener("click", () => {
        kernel.rules.remove(rule.id);
        renderRules();
      });
      const when = [
        rule.when.path ? t("path {path}", { path: rule.when.path }) : rule.when.on,
        rule.when.contains ? t("text contains {text}", { text: rule.when.contains }) : "",
      ]
        .filter(Boolean)
        .join(" · ");
      const then = rule.actions
        .map((action) =>
          action.kind === "append"
            ? t("append to {path}", { path: action.path })
            : action.kind === "write"
              ? t("write {path}", { path: action.path })
              : action.kind === "notify"
                ? t("notify")
                : t("run {recipe}", { recipe: action.recipe }),
        )
        .join(", ");
      rulesEl.append(
        el("div", { className: "pipe-rule", dataset: { enabled: String(rule.enabled) } }, [
          el("span", { className: "rule-name", text: rule.name }),
          el("span", { className: "rule-when mono truncate", text: when }),
          el("span", { className: "rule-then mono truncate", text: then }),
          toggle,
          remove,
        ]),
      );
    }
  };

  const renderRecipes = (): void => {
    clear(recipesEl);
    const recipes = kernel.recipes.list();
    if (recipes.length === 0) {
      recipesEl.append(
        el("p", {
          className: "pipe-links-empty faint",
          text: t("No recipes yet. Link two ports, add operators, then save the chain as a tool."),
        }),
      );
      return;
    }
    for (const recipe of recipes) {
      const run = el("button", {
        className: "btn btn--sm",
        html: `${icon("play", 12)}<span>${t("Run")}</span>`,
        attrs: { type: "button", "data-role": "recipe-run", "data-recipe": recipe.id },
      });
      run.addEventListener("click", () => {
        const result = kernel.recipes.run(recipe.id, kernel.pipes);
        kernel.notify(
          result.ok
            ? t("Recipe running: {name}", { name: recipe.name })
            : t("Recipe failed: {error}", { error: result.error ?? "" }),
          result.ok ? "success" : "warn",
        );
        render();
      });
      const live = el("button", {
        className: "icon-btn",
        html: icon(recipe.live ? "bolt" : "dot", 13),
        attrs: {
          type: "button",
          "aria-pressed": String(recipe.live),
          title: recipe.live ? t("Stop this flow") : t("Run it live, with no module open"),
          "data-role": "recipe-live",
        },
      });
      live.addEventListener("click", () => {
        kernel.recipes.setLive(recipe.id, !recipe.live);
        kernel.notify(
          recipe.live
            ? t("Flow stopped: {name}", { name: recipe.name })
            : t("Live flow on: {name}", { name: recipe.name }),
          "success",
        );
        renderRecipes();
      });
      const pin = el("button", {
        className: "icon-btn",
        html: icon(recipe.pinned ? "bolt" : "dot", 13),
        attrs: {
          type: "button",
          "aria-pressed": String(recipe.pinned),
          title: recipe.pinned ? t("Unpin") : t("Pin to the top"),
          "data-role": "recipe-pin",
        },
      });
      pin.addEventListener("click", () => {
        kernel.recipes.pin(recipe.id, !recipe.pinned);
        render();
      });
      const remove = el("button", {
        className: "icon-btn",
        html: icon("trash", 13),
        attrs: { type: "button", "aria-label": t("Delete recipe {name}", { name: recipe.name }) },
      });
      remove.addEventListener("click", () => {
        kernel.recipes.remove(recipe.id);
        render();
      });
      recipesEl.append(
        el("div", { className: "pipe-recipe", dataset: { pinned: String(recipe.pinned) } }, [
          el("span", { className: "pipe-recipe-name", text: recipe.name }),
          el("span", { className: "pipe-recipe-ops mono truncate", text: recipe.transform || t("passthrough") }),
          run,
          live,
          pin,
          remove,
        ]),
      );
    }
  };

  const renderSoon = debounce(render, 120);

  const dialog = el(
    "dialog",
    { className: `${DIALOG_CLASS} aether-dialog` },
    [
      el("header", { className: "pipeboard-head" }, [
        el("div", {}, [
          el("span", { className: "micro", text: t("Live routing") }),
          el("h2", { className: "pipeboard-title", text: t("Pipes") }),
          el("p", {
            className: "pipeboard-lede",
            text: t("Connect an output to an input. Values move through the kernel event bus the moment the source changes."),
          }),
          el("p", {
            className: "pipeboard-ops-hint mono",
            text: t("operators: trim · upper · lower · first:N · last:N · grep:text · drop:text · head:N"),
          }),
        ]),
        el("div", { className: "pipeboard-head-tools" }, [countEl, closeBtn]),
      ]),
      el("div", { className: "pipeboard-body" }, [
        el("section", { className: "pipe-section" }, [
          el("div", { className: "pipe-section-head" }, [
            el("span", { className: "micro", text: t("Outputs") }),
            el("span", { className: "pipe-section-hint", text: t("sources") }),
          ]),
          outputsEl,
        ]),
        el("section", { className: "pipe-section" }, [
          el("div", { className: "pipe-section-head" }, [
            el("span", { className: "micro", text: t("Inputs") }),
            el("span", { className: "pipe-section-hint", text: t("targets") }),
          ]),
          inputsEl,
        ]),
        status,
        el("section", { className: "pipe-links-wrap" }, [
          el("div", { className: "pipe-section-head" }, [
            el("span", { className: "micro", text: t("Links") }),
            el("span", { className: "pipe-section-hint", text: t("live · synchronous") }),
          ]),
          linksEl,
        ]),
        el("section", { className: "pipe-links-wrap" }, [
          el("div", { className: "pipe-section-head" }, [
            el("span", { className: "micro", text: t("Recipes") }),
            el("span", { className: "pipe-section-hint", text: t("saved tools · they outlive the session") }),
          ]),
          recipesEl,
        ]),
        el("section", { className: "pipe-links-wrap" }, [
          el("div", { className: "pipe-section-head" }, [
            el("span", { className: "micro", text: t("Rules") }),
            el("span", { className: "pipe-section-hint", text: t("when → then · stored in the workspace") }),
          ]),
          rulesEl,
        ]),
      ]),
      el("footer", { className: "pipeboard-foot" }, [
        el("span", {
          className: "pipeboard-hint",
          text: t("Alt+P opens this board. Links close with their module."),
        }),
        el("button", {
          className: "btn",
          text: t("Done"),
          attrs: { type: "button" },
        }),
      ]),
    ],
  );

  const close = (): void => closeModal(dialog);
  closeBtn.addEventListener("click", close);
  const done = dialog.querySelector<HTMLButtonElement>(".pipeboard-foot .btn");
  done?.addEventListener("click", close);
  dialog.addEventListener("close", () => {
    renderSoon.cancel();
    offChange();
    offData();
    dialog.remove();
  });

  const offChange = kernel.bus.on("pipe:change", render);
  const offData = kernel.bus.on("pipe:data", renderSoon);

  render();
  document.body.append(dialog);
  openModal(dialog);
  closeBtn.focus();
}

function outputCard(
  port: PipePort,
  kernel: Kernel,
  selected: boolean,
  toggle: () => void,
): HTMLElement {
  const latest = kernel.pipes.latestValue(port.key);
  const card = el(
    "button",
    {
      className: "pipe-port",
      attrs: { type: "button", "aria-pressed": String(selected) },
      dataset: { selected: String(selected), direction: "out" },
    },
    [
      el("span", { className: "pipe-port-app micro", text: port.appName }),
      el("span", { className: "pipe-port-name", text: port.name }),
      el("span", { className: "pipe-port-meta" }, [
        el("span", { className: "pipe-kind mono", text: pipeKindLabel(port.kind) }),
        el("span", { className: "pipe-port-preview mono truncate", text: latest?.preview ?? "no value yet" }),
      ]),
    ],
  );
  card.addEventListener("click", toggle);
  return card;
}

function inputCard(
  port: PipePort,
  _kernel: Kernel,
  dimmed: boolean,
  connect: () => void,
): HTMLElement {
  const card = el(
    "button",
    {
      className: "pipe-port",
      attrs: { type: "button" },
      dataset: { direction: "in", dimmed: String(dimmed) },
    },
    [
      el("span", { className: "pipe-port-app micro", text: port.appName }),
      el("span", { className: "pipe-port-name", text: port.name }),
      el("span", { className: "pipe-port-meta" }, [
        el("span", { className: "pipe-kind mono", text: pipeKindLabel(port.kind) }),
        el("span", { className: "pipe-port-description truncate", text: port.description ?? "ready" }),
      ]),
    ],
  );
  card.addEventListener("click", connect);
  return card;
}

function emptyPort(title: string, hint: string): HTMLElement {
  return el("div", { className: "pipe-empty" }, [
    el("span", { className: "pipe-empty-title", text: title }),
    el("span", { className: "pipe-empty-hint", text: hint }),
  ]);
}

/** Used by tests and future panels. */
export function pipeSummary(state: PipeState): string {
  return t("{out} out · {in} in · {links} links", {
    out: state.outputs.length,
    in: state.inputs.length,
    links: state.links.length,
  });
}
