const SYSTEM = "midnight-gambit";
const LIBRARY = "customDebuffs";
const ACTIVE = "activeDebuffs";
const DROP_TYPE = "MGDebuff";

const BUILT_INS = [
	["mortal-track", "Mortal Track", "fa-kit fa-mortal-strain", "Remember to update your Mortal Track."],
	["soul-track", "Soul Track", "fa-kit fa-soul-strain", "Remember to update your Soul Track."],
	["stunned", "Stunned", "fa-solid fa-sparkles"],
	["unconscious", "Unconscious", "fa-solid fa-moon"],
	["decay", "Decay", "fa-solid fa-chevrons-down"],
	["warded", "Warded", "fa-solid fa-shield"],
	["silenced", "Silenced", "fa-solid fa-volume-xmark"],
	["blinded", "Blinded", "fa-solid fa-eye-slash"],
	["regen", "Regen", "fa-solid fa-cross"],
	["restrained", "Restrained", "fa-solid fa-spider-web"],
	["invisible", "Invisible", "fa-solid fa-hood-cloak"],
	["empowered", "Empowered", "fa-solid fa-bicep"],
	["counter", "Counter", "fa-solid fa-rotate-left", "Remember this enemy's countdown."]
].map(([id, name, icon, flavor = ""]) => ({ id, name, icon, flavor }));

const panels = new Set();
const focusedCards = new Map();
const openGrids = new Set();

function definitions() {
	return [...BUILT_INS, ...game.settings.get(SYSTEM, LIBRARY)];
}

function getActor(context) {
	if (context !== "director") return game.actors.get(context);
	const selected = canvas?.tokens?.controlled ?? [];
	return selected.length === 1 ? selected[0].actor : null;
}

function activeDebuffs(actor, library = definitions()) {
	const active = actor?.getFlag(SYSTEM, ACTIVE) ?? {};
	return library.filter(({ id }) => active[id] === true);
}

function focusedIndex(actor, active) {
	return Math.max(0, active.findIndex(({ id }) => id === focusedCards.get(actor.uuid)));
}

function renderCard(debuff, escape, extraClass = "") {
	return `
		<div class="mg-debuff-card ${extraClass}" ${extraClass ? 'aria-hidden="true"' : ""}>
			<i class="${escape(debuff.icon)}" aria-hidden="true"></i>
			<strong>${escape(debuff.name)}</strong>
			${debuff.flavor && !extraClass ? `<p>${escape(debuff.flavor)}</p>` : ""}
		</div>
	`;
}

function renderContents(actor, context, escape) {
	const library = definitions();
	const active = activeDebuffs(actor, library);
	const activeIds = new Set(active.map(({ id }) => id));
	const index = actor ? focusedIndex(actor, active) : 0;
	const current = active[index];
	const canChange = actor?.isOwner;
	const multiple = active.length > 1;
	const isOpen = openGrids.has(context);

	return `
		<h3 class="mg-debuff-title">Debuffs</h3>
		${context === "director" ? `<p class="mg-debuff-selection">${actor ? escape(actor.name) : "Select one token or drag a debuff onto a token."}</p>` : ""}
		<div class="mg-debuff-slider">
			${current ? `
				${multiple ? renderCard(active[(index - 1 + active.length) % active.length], escape, "is-previous") : ""}
				${multiple ? renderCard(active[(index + 1) % active.length], escape, "is-next") : ""}
				${renderCard(current, escape)}
			` : '<p class="mg-debuff-empty">No active debuffs</p>'}
		</div>
		${current ? `
			<div class="mg-debuff-controls" role="group" aria-label="Debuff card controls">
				<button type="button" data-step="-1" aria-label="Previous debuff" ${multiple ? "" : "disabled"}><i class="fa-solid fa-chevron-left"></i></button>
				<button type="button" data-cleanse="${escape(current.id)}" aria-label="Cleanse ${escape(current.name)}" title="Cleanse ${escape(current.name)}" ${canChange ? "" : "disabled"}><i class="fa-solid fa-xmark"></i></button>
				<button type="button" data-step="1" aria-label="Next debuff" ${multiple ? "" : "disabled"}><i class="fa-solid fa-chevron-right"></i></button>
			</div>
		` : ""}
		<button type="button" class="mg-seeall-toggle mg-debuff-reveal" data-debuff-reveal aria-expanded="${isOpen}">
			<i class="fa-solid fa-chevron-down" aria-hidden="true"></i>
		</button>
		<div class="mg-debuff-reveal-body ${isOpen ? "is-open" : ""}" ${isOpen ? "" : "inert"}>
			<div class="mg-debuff-grid">
				${library.map(({ id, name, icon }) => `
					<button type="button" data-debuff="${escape(id)}" draggable="true" title="${escape(name)}"
						aria-label="${escape(name)}" aria-pressed="${activeIds.has(id)}" aria-disabled="${!canChange}">
						<i class="${escape(icon)}" aria-hidden="true"></i>
					</button>
				`).join("")}
				${game.user.isGM ? '<button type="button" data-add-debuff title="Add custom debuff" aria-label="Add custom debuff"><i class="fa-solid fa-plus"></i></button>' : ""}
			</div>
		</div>
	`;
}

export function renderDebuffs(actor, escape, director = false) {
	const context = director ? "director" : escape(actor.id);
	const target = director ? getActor(context) : actor;
	return `<section class="mg-debuffs" data-mg-debuffs="${context}">${renderContents(target, context, escape)}</section>`;
}

async function changeDebuff(actor, id, mode) {
	if (!actor?.isOwner || !definitions().some(debuff => debuff.id === id)) return;
	const active = activeDebuffs(actor);
	const index = active.findIndex(debuff => debuff.id === id);
	const removing = index >= 0 && mode !== "apply";
	if (mode === "cleanse" && !removing) return;

	if (removing) {
		if (focusedCards.get(actor.uuid) === id || index === focusedIndex(actor, active)) {
			focusedCards.set(actor.uuid, active[index + 1]?.id ?? active[index - 1]?.id);
		}
		await actor.unsetFlag(SYSTEM, `${ACTIVE}.${id}`);
	} else {
		focusedCards.set(actor.uuid, id);
		if (index < 0) await actor.update({ [`flags.${SYSTEM}.${ACTIVE}.${id}`]: true });
	}
	refreshPanels();
}

function openDebuffEditor() {
	const dialog = new Dialog({
		title: "Add Custom Debuff",
		content: `
			<form>
				<div class="form-group"><label>Name</label><input name="name" required maxlength="80"></div>
				<div class="form-group"><label>Flavor</label><textarea name="flavor" rows="4"></textarea></div>
				<div data-debuff-icon-field></div>
				<button type="submit"><i class="fa-solid fa-plus"></i> Add</button>
			</form>
		`,
		render: html => {
			const picker = globalThis.MGActorSidebar.createIconPicker({
				name: "icon", label: "Icon", defaultLabel: "sparkles"
			});
			html[0].querySelector("[data-debuff-icon-field]").replaceWith(picker);
			const form = html[0].querySelector("form");
			const submit = form.querySelector('[type="submit"]');
			form.addEventListener("keydown", event => {
				if (event.key === "Enter") event.stopPropagation();
			});
			form.addEventListener("submit", async event => {
				event.preventDefault();
				if (submit.disabled) return;
				const data = new FormData(form);
				const name = data.get("name").trim();
				if (!name) {
					ui.notifications.warn("Enter a name for the debuff.");
					return;
				}
				const debuff = {
					id: randomID(),
					name,
					flavor: data.get("flavor").trim(),
					icon: data.get("icon") || "fa-solid fa-sparkles"
				};
				submit.disabled = true;
				try {
					await game.settings.set(SYSTEM, LIBRARY, [...game.settings.get(SYSTEM, LIBRARY), debuff]);
					await dialog.close();
				} catch (error) {
					ui.notifications.error("Could not save the custom debuff.");
					console.error(error);
					submit.disabled = false;
				}
			});
		},
		buttons: { cancel: { label: "Cancel" } }
	});
	dialog.render(true);
}

function refreshPanel(panel, escape) {
	const focused = panel.ownerDocument.activeElement;
	const buttons = [...panel.querySelectorAll("button")];
	const focusIndex = buttons.indexOf(focused);
	const context = panel.dataset.mgDebuffs;
	panel.innerHTML = renderContents(getActor(context), context, escape);
	if (focusIndex >= 0) {
		panel.querySelectorAll("button")[focusIndex]?.focus({ preventScroll: true });
	}
}

function refreshPanels(directorOnly = false) {
	for (const binding of panels) {
		const { panel, escape } = binding;
		if (!panel.isConnected || panel.ownerDocument.defaultView?.closed) {
			panels.delete(binding);
		} else if (!directorOnly || panel.dataset.mgDebuffs === "director") {
			refreshPanel(panel, escape);
		}
	}
}

export function bindDebuffs(root, escape) {
	for (const panel of root?.querySelectorAll("[data-mg-debuffs]:not([data-bound])") ?? []) {
		panel.dataset.bound = "true";
		panels.add({ panel, escape });

		panel.addEventListener("dragstart", event => {
			const button = event.target.closest("[data-debuff]");
			if (!button) return;
			event.dataTransfer.setData("text/plain", JSON.stringify({ type: DROP_TYPE, id: button.dataset.debuff }));
			event.dataTransfer.effectAllowed = "copy";
		});

		panel.addEventListener("click", async event => {
			const button = event.target.closest("button");
			if (!button) return;
			if (button.hasAttribute("data-debuff-reveal")) {
				const context = panel.dataset.mgDebuffs;
				const body = panel.querySelector(".mg-debuff-reveal-body");
				const isOpen = !body.classList.contains("is-open");
				if (isOpen) openGrids.add(context);
				else openGrids.delete(context);
				body.classList.toggle("is-open", isOpen);
				body.toggleAttribute("inert", !isOpen);
				button.setAttribute("aria-expanded", String(isOpen));
				return;
			}
			if (button.hasAttribute("data-add-debuff") && game.user.isGM) {
				openDebuffEditor();
				return;
			}
			const actor = getActor(panel.dataset.mgDebuffs);
			if (!actor) return;
			const { debuff, cleanse, step } = button.dataset;
			try {
				if (debuff) await changeDebuff(actor, debuff, "toggle");
				if (cleanse) await changeDebuff(actor, cleanse, "cleanse");
				if (step) {
					const active = activeDebuffs(actor);
					const index = (focusedIndex(actor, active) + Number(step) + active.length) % active.length;
					focusedCards.set(actor.uuid, active[index].id);
					refreshPanel(panel, escape);
				}
			} catch (error) {
				ui.notifications.error("Could not update the debuff.");
				console.error(error);
			}
		});
	}
}

/* World definitions and canvas application
----------------------------------------------------------------------*/
Hooks.once("init", () => {
	game.settings.register(SYSTEM, LIBRARY, {
		scope: "world",
		config: false,
		type: Array,
		default: [],
		onChange: () => refreshPanels()
	});
});

Hooks.on("controlToken", () => refreshPanels(true));
Hooks.on("canvasReady", () => refreshPanels(true));
Hooks.on("canvasTearDown", () => queueMicrotask(() => refreshPanels(true)));
Hooks.on("updateActor", (actor, changes) => {
	if (changes.flags?.[SYSTEM]?.[ACTIVE]) refreshPanels();
});
Hooks.on("updateToken", () => refreshPanels(true));
Hooks.on("dropCanvasData", (sceneCanvas, data) => {
	if (data.type !== DROP_TYPE) return;
	const token = [...sceneCanvas.tokens.placeables].reverse().find(token =>
		token.visible && token.isVisible && token.bounds.contains(data.x, data.y)
	);
	if (!token?.actor?.isOwner) {
		ui.notifications.warn("Drop the debuff onto a token you control.");
		return false;
	}
	changeDebuff(token.actor, data.id, "apply").catch(error => {
		ui.notifications.error("Could not apply the debuff.");
		console.error(error);
	});
	return false;
});
