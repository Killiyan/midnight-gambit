import { activeDebuffs, changeDebuff, definitions, isAutomaticTrackDebuff, renderCard } from "./debuffs.js";
import { mgGetActorCurrentStrainCapacity } from "./mg-ui.js";
import { mgGetStrainRollEffects } from "../roll-utils.js";
import { canShowRangeBands, rangeBandsVisible, toggleRangeBands } from "./range-bands.js";

const TRACK_ICONS = { mortal: "fa-mortal-strain", soul: "fa-soul-strain" };
const TRACK_MAX = 5;
const bindings = new WeakMap();
const escape = value => String(value).replace(/[&<>"']/g, character =>
	({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character]);

function control(action, icon, label, attributes = "") {
	return `<button type="button" class="mg-token-control" data-mg-token-action="${action}" title="${label}" aria-label="${label}" ${attributes}>
		<i class="${icon}" aria-hidden="true"></i>
	</button>`;
}

function canViewTokenHud(actor) {
	return Boolean(actor?.testUserPermission(game.user, "OBSERVER"));
}

function refresh(hud) {
	const binding = bindings.get(hud);
	const token = hud.object;
	if (!binding?.panel.isConnected || binding.token !== token) return;
	const { panel, native } = binding;
	const actor = token.actor;
	if (!canViewTokenHud(actor)) {
		panel.replaceChildren();
		return;
	}
	const library = definitions();
	const active = activeDebuffs(actor, library);
	const activeIds = new Set(active.map(({ id }) => id));
	const preview = active.find(({ id }) => id === binding.preview);
	binding.preview = preview?.id;
	const focused = panel.ownerDocument.activeElement;
	const focusKey = focused?.closest(".mg-token-hud-content") === panel ? focused.dataset.mgTokenAction : null;
	const focusId = focused?.dataset.debuffId;
	const strip = panel.querySelector(".mg-token-debuff-strip");
	const scrollLeft = strip?.scrollLeft ?? 0;

	panel.innerHTML = `
		<div class="mg-token-strain">
			${Object.entries(TRACK_ICONS).map(([track, icon]) => {
				const capacity = mgGetActorCurrentStrainCapacity(actor, track);
				const damage = mgGetStrainRollEffects(actor, track).track;
				const remaining = Math.max(0, TRACK_MAX - damage);
				const label = `${track === "mortal" ? "Mortal" : "Soul"} Capacity ${capacity}, Track remaining ${remaining} of ${TRACK_MAX}`;
				return `<span title="${label}" aria-label="${label}"><i class="fa-kit ${icon}" aria-hidden="true"></i> ${capacity} / ${remaining}</span>`;
			}).join("")}
		</div>
		<div class="mg-token-actions">
			${actor.isOwner && native.visibility ? control("visibility", "fa-solid fa-eye-slash", "Toggle token visibility",
				`aria-pressed="${token.document.hidden}"`) : ""}
			${actor.isOwner && native.config ? control("config", "fa-solid fa-gear", "Token settings") : ""}
			${control("grid", "fa-solid fa-angles-down", "Debuffs", `aria-expanded="${binding.gridOpen}"`)}
			${canShowRangeBands(token) ? control("range", "fa-solid fa-bullseye", "Range Bands", `aria-pressed="${rangeBandsVisible(token)}"`) : ""}
			${binding.gridOpen ? `<div class="mg-token-debuff-grid mg-debuff-grid" role="group" aria-label="Apply debuffs">
				${library.map(({ id, name, icon }) => `<button type="button" data-mg-token-action="toggle" data-debuff-id="${escape(id)}"
					title="${escape(name)}" aria-label="${escape(name)}" aria-pressed="${activeIds.has(id)}"
					aria-disabled="${!actor.isOwner || isAutomaticTrackDebuff(actor, id)}">
					<i class="${escape(icon)}" aria-hidden="true"></i>
				</button>`).join("")}
			</div>` : ""}
		</div>
		${active.length ? `<div class="mg-token-debuff-tray">
			<div class="mg-token-debuff-reveal" ${binding.trayOpen ? "" : "inert"}>
				<div class="mg-token-debuff-reveal-inner">
					<div class="mg-token-debuff-strip" role="group" aria-label="Active debuffs">
						${active.map(({ id, name, icon }) => control("preview", escape(icon), escape(name),
							`data-debuff-id="${escape(id)}" aria-expanded="${preview?.id === id}"`)).join("")}
					</div>
				</div>
			</div>
			${control("tray", "fa-solid fa-chevron-down", "Show or hide active debuffs", `aria-expanded="${binding.trayOpen}"`)}
		</div>` : ""}
		${preview ? `<div class="mg-token-debuff-preview">
			${renderCard(preview, escape)}
			${control("close", "fa-solid fa-xmark", "Close debuff card")}
		</div>` : ""}
	`;
	const newStrip = panel.querySelector(".mg-token-debuff-strip");
	if (newStrip) newStrip.scrollLeft = scrollLeft;
	if (focusKey) {
		const button = [...panel.querySelectorAll("[data-mg-token-action]")].find(candidate =>
			candidate.dataset.mgTokenAction === focusKey && candidate.dataset.debuffId === focusId);
		button?.focus({ preventScroll: true });
	}
}

Hooks.on("renderTokenHUD", (hud, html) => {
	const root = html[0] ?? html;
	if (!hud.object?.actor || !root?.querySelector) return;
	const panel = root.ownerDocument.createElement("div");
	panel.className = "mg-token-hud-content mg-debuffs";
	const native = {
		config: root.querySelector('[data-action="config"]'),
		visibility: root.querySelector('[data-action="visibility"]')
	};
	// Keep Foundry's bound controls and status markup available to its internal HUD methods.
	for (const column of root.querySelectorAll(":scope > .col")) column.style.display = "none";
	const previous = bindings.get(hud);
	const sameToken = previous?.token === hud.object;
	const binding = {
		token: hud.object, panel, native,
		gridOpen: sameToken && previous.gridOpen,
		trayOpen: sameToken && previous.trayOpen,
		preview: sameToken ? previous.preview : undefined
	};
	bindings.set(hud, binding);
	panel.addEventListener("wheel", event => {
		const strip = event.target.closest(".mg-token-debuff-strip");
		if (!strip || event.ctrlKey || !event.deltaY || strip.scrollWidth <= strip.clientWidth ||
			Math.abs(event.deltaX) >= Math.abs(event.deltaY)) return;

		event.preventDefault();
		event.stopPropagation();
		const scale = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? strip.clientWidth : 1;
		strip.scrollLeft += event.deltaY * scale;
	}, { passive: false });
	panel.addEventListener("click", async event => {
		const button = event.target.closest("[data-mg-token-action]");
		if (!button || button.getAttribute("aria-disabled") === "true" || hud.object !== binding.token) return;
		if (!canViewTokenHud(binding.token.actor)) return;
		event.stopPropagation();
		const { mgTokenAction: action, debuffId: id } = button.dataset;
		if (native[action]) {
			if (binding.token.actor.isOwner) native[action].click();
			return;
		}
		if (action === "range") {
			toggleRangeBands(binding.token);
			button.setAttribute("aria-pressed", String(rangeBandsVisible(binding.token)));
			return;
		}
		if (action === "grid") binding.gridOpen = !binding.gridOpen;
		if (action === "tray") {
			binding.trayOpen = !binding.trayOpen;
			button.setAttribute("aria-expanded", String(binding.trayOpen));
			panel.querySelector(".mg-token-debuff-reveal").inert = !binding.trayOpen;
			if (!binding.trayOpen) {
				binding.preview = undefined;
				panel.querySelector(".mg-token-debuff-preview")?.remove();
				panel.querySelector('[data-mg-token-action="preview"][aria-expanded="true"]')
					?.setAttribute("aria-expanded", "false");
			}
			return;
		}
		if (action === "preview") binding.preview = binding.preview === id ? undefined : id;
		if (action === "close") binding.preview = undefined;
		if (action === "toggle") {
			if (!binding.token.actor.isOwner) return;
			try {
				await changeDebuff(binding.token.actor, id, "toggle");
			} catch (error) {
				ui.notifications.error("Could not update the debuff.");
				console.error(error);
			}
		}
		refresh(hud);
	});
	root.append(panel);
	refresh(hud);
});

function refreshCurrentHud(actor) {
	const hud = canvas?.hud?.token;
	if (hud?.object && (!actor || hud.object.actor?.uuid === actor.uuid)) refresh(hud);
}

function syncSelectedTokenHud() {
	const hud = canvas?.hud?.token;
	if (!hud) return;
	const controlled = canvas.tokens?.controlled ?? [];
	const token = controlled.length === 1 ? controlled[0] : null;
	if (token && canViewTokenHud(token.actor) && token._canHUD(game.user)) {
		if (hud.object !== token) hud.bind(token);
	} else if (hud.object && !controlled.includes(hud.object)) {
		hud.clear();
	}
}

Hooks.once("init", () => {
	CONFIG.Token.objectClass = class MidnightGambitToken extends CONFIG.Token.objectClass {
		_canHUD(user, event) {
			return super._canHUD(user, event) || (!canvas.controls.ruler.active && canShowRangeBands(this, user));
		}

		_onClickRight(event) {
			// An Observer may open a read-only HUD, but must not control the token.
			if (!this.actor?.isOwner && canShowRangeBands(this)) {
				const hud = this.layer.hud;
				if (hud.object === this) hud.clear();
				else hud.bind(this);
				event.stopPropagation();
				return;
			}
			return super._onClickRight(event);
		}

		_onClickLeft(event) {
			const alreadySelected = this.controlled && !event.shiftKey && game.activeTool !== "target";
			const result = super._onClickLeft(event);
			// Foundry clears the HUD on a repeat click without firing controlToken.
			if (alreadySelected) queueMicrotask(syncSelectedTokenHud);
			return result;
		}
	};
});

Hooks.on("controlToken", () => queueMicrotask(syncSelectedTokenHud));
Hooks.on("refreshToken", (token, flags) => {
	const hud = canvas?.hud?.token;
	if (hud?.object === token && (flags.refreshPosition || flags.refreshSize)) {
		hud.setPosition();
	}
});
Hooks.on("updateActor", actor => refreshCurrentHud(actor));
Hooks.on("updateScene", scene => { if (scene === canvas.scene) refreshCurrentHud(); });
Hooks.on("updateUser", user => { if (user.id === game.user.id) refreshCurrentHud(); });
Hooks.on("updateToken", token => {
	const hud = canvas?.hud?.token;
	if (hud?.object?.document === token) refresh(hud);
});
for (const event of ["createItem", "updateItem", "deleteItem"]) {
	Hooks.on(event, item => { if (item.actor) refreshCurrentHud(item.actor); });
}
Hooks.on("mgDebuffDefinitionsChanged", () => refreshCurrentHud());
