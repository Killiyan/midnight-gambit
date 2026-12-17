import { mgGetStrainRollEffects } from "../roll-utils.js";

const SYSTEM = "midnight-gambit";
const LIBRARY = "customDebuffs";
const ACTIVE = "activeDebuffs";
const DROP_TYPE = "MGDebuff";
const TRACK_DEBUFFS = new Map([["mortal-track", "mortal"], ["soul-track", "soul"]]);

const BUILT_INS = [
	["mortal-track", "Mortal Track", "fa-kit fa-mortal-strain", "Track damage has impacted your physical ability lowering your effectiveness."],
	["soul-track", "Soul Track", "fa-kit fa-soul-strain", "Track damage has impacted your mental ability lowering your effectiveness."],
	["counter", "Counter", "fa-solid fa-rotate-left", "Your counter is down. You have utilized a counter on a Complication or Failure this turn."],
	["warded", "Warded", "fa-solid fa-shield", "Shielded from certain effects."],
	["regenerative-ward", "Regenerative Ward", "fa-solid fa-shield-plus", "Gaining capacity over time."],
	["regen", "Regen", "fa-solid fa-cross", "Healing strain over time."],
	["empowered", "Empowered", "fa-solid fa-bicep", "Momentary enhancement increasing your prowess in some way"],
	["invisible", "Invisible", "fa-solid fa-hood-cloak", "Unseen to the naked eye avoiding detection through normal means."],
	["decay", "Decay", "fa-solid fa-chevrons-down", "Taking Strain over a period of time."],
	["stunned", "Stunned", "fa-solid fa-sparkles", "Momentarily disabled and unable to act."],
	["unconscious", "Unconscious", "fa-solid fa-moon", "Asleep, or disabled and unable to respond to external circumstances."],
	["silenced", "Silenced", "fa-solid fa-volume-xmark", "Unable to utilize your voice, or Spark effectively."],
	["blinded", "Blinded", "fa-solid fa-eye-slash", "Low vision, unable to effectively operate on any interaction utilizing sight."],
	["restrained", "Restrained", "fa-solid fa-spider-web", "Restricted movement or interactions"]
].map(([id, name, icon, flavor]) => ({ id, name, icon, flavor }));

const panels = new Set();
const focusedCards = new Map();
const openGrids = new Set();
const rotatingPanels = new WeakSet();
const cleansingPanels = new WeakSet();

function definitions() {
	return [...BUILT_INS, ...game.settings.get(SYSTEM, LIBRARY)];
}

function getActor(context) {
	if (context !== "director") return game.actors.get(context);
	const selected = canvas?.tokens?.controlled ?? [];
	return selected.length === 1 ? selected[0].actor : null;
}

function isAutomaticTrackDebuff(actor, id) {
	const track = TRACK_DEBUFFS.get(id);
	return !!track && mgGetStrainRollEffects(actor, track).diePenalty < 0;
}

function activeDebuffs(actor, library = definitions()) {
	const active = actor?.getFlag(SYSTEM, ACTIVE) ?? {};
	return library.filter(({ id }) => active[id] === true || isAutomaticTrackDebuff(actor, id));
}

function focusedIndex(actor, active) {
	return Math.max(0, active.findIndex(({ id }) => id === focusedCards.get(actor.uuid)));
}

function renderCard(debuff, escape, extraClass = "") {
	return `
		<div class="mg-debuff-card ${extraClass}" data-card-id="${escape(debuff.id)}" ${extraClass ? 'aria-hidden="true"' : ""}>
			<div class="mg-debuff-card-heading">
				<i class="${escape(debuff.icon)}" aria-hidden="true"></i>
				<strong>${escape(debuff.name)}</strong>
			</div>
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
	if (current) focusedCards.set(actor.uuid, current.id);
	const canChange = actor?.isOwner;
	const automaticPrimary = isAutomaticTrackDebuff(actor, current?.id);
	const multiple = active.length > 1;
	const isOpen = openGrids.has(context);

	return `
		${context === "director" ? "" : '<h3 class="mg-debuff-title"><i class="fa-solid fa-angles-down"></i> <span>Debuffs</span></h3>'}
		${context === "director" ? `<p class="mg-debuff-selection">
			${actor ? `<img class="mg-debuff-selection-portrait" src="${escape(actor.img || "icons/svg/mystery-man.svg")}" alt="">` : ""}
			<span>${actor ? escape(actor.name) : "Select one token or drag a debuff onto a token."}</span>
		</p>` : ""}
		${context !== "director" ? '<div class="mg-debuff-player-reveal">' : ""}
		<div class="mg-debuff-card-slot ${current ? "is-open" : ""} ${context === "director" ? "has-empty-message" : ""}" ${current || context === "director" ? "" : "inert"}>
		<div class="mg-debuff-card-slot-inner">
		<div class="mg-debuff-slider" data-actor-uuid="${escape(actor?.uuid ?? "")}">
			${current ? `
				${(active.length > 2 || (multiple && index === 1)) ? renderCard(active[(index - 1 + active.length) % active.length], escape, "is-previous") : ""}
				${(active.length > 2 || (multiple && index === 0)) ? renderCard(active[(index + 1) % active.length], escape, "is-next") : ""}
				${renderCard(current, escape)}
			` : context === "director" ? '<p class="mg-debuff-empty">No active debuffs</p>' : ""}
		</div>
		${current ? `
			<div class="mg-debuff-controls" role="group" aria-label="Debuff card controls">
				<button type="button" data-step="-1" aria-label="Previous debuff" ${multiple ? "" : "disabled"}><i class="fa-solid fa-chevron-left"></i></button>
				<button type="button" data-cleanse="${escape(current.id)}" aria-label="Cleanse ${escape(current.name)}" title="${automaticPrimary ? "Active while Track damage is 2 or higher" : `Cleanse ${escape(current.name)}`}" ${canChange && !automaticPrimary ? "" : "disabled"}><i class="fa-solid fa-minus "></i></button>
				<button type="button" data-step="1" aria-label="Next debuff" ${multiple ? "" : "disabled"}><i class="fa-solid fa-chevron-right"></i></button>
			</div>
		` : ""}
		</div></div>
		<button type="button" class="mg-seeall-toggle mg-debuff-reveal" data-debuff-reveal aria-expanded="${isOpen}">
			<i class="fa-solid fa-chevron-down" aria-hidden="true"></i>
		</button>
		${context !== "director" ? "</div>" : ""}
		<div class="mg-debuff-reveal-body ${isOpen ? "is-open" : ""}" ${isOpen ? "" : "inert"}>
			<div class="mg-debuff-grid">
				${library.map(({ id, name, icon }) => `
					<button type="button" data-debuff="${escape(id)}" draggable="true" title="${escape(name)}"
						aria-label="${escape(name)}" aria-pressed="${activeIds.has(id)}" aria-disabled="${!canChange || isAutomaticTrackDebuff(actor, id)}">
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
	if (!actor?.isOwner || isAutomaticTrackDebuff(actor, id) || !definitions().some(debuff => debuff.id === id)) return;
	const active = activeDebuffs(actor);
	const index = active.findIndex(debuff => debuff.id === id);
	const removing = index >= 0 && mode !== "apply";
	if (mode === "cleanse" && !removing) return;

	if (removing) {
		if (focusedCards.get(actor.uuid) === id || index === focusedIndex(actor, active)) {
			focusedCards.set(actor.uuid, active[index + 1]?.id ?? active[index - 1]?.id);
		}
		await actor.unsetFlag(SYSTEM, `${ACTIVE}.${id}`);
	} else if (index < 0) {
		const current = active[focusedIndex(actor, active)];
		if (current) focusedCards.set(actor.uuid, current.id);
		await actor.update({ [`flags.${SYSTEM}.${ACTIVE}.${id}`]: true });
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

const cardSlotAnimations = new WeakMap();

function replaceSliderCards(slider, nextSlider, template, reducedMotion) {
	const samePrimary = nextSlider.dataset.actorUuid === slider.dataset.actorUuid &&
		slider.querySelector("[data-card-id]:not([aria-hidden])")?.dataset.cardId ===
		nextSlider.querySelector("[data-card-id]:not([aria-hidden])")?.dataset.cardId;
	const fading = new Set();
	if (samePrimary && !reducedMotion) {
		const sliderRect = slider.getBoundingClientRect();
		const view = slider.ownerDocument.defaultView;
		const activeIds = new Set([...template.content.querySelectorAll('[data-debuff][aria-pressed="true"]')]
			.map(button => button.dataset.debuff));
		for (const card of slider.querySelectorAll(".is-previous, .is-next")) {
			if (activeIds.has(card.dataset.cardId)) continue;
			const rect = card.getBoundingClientRect();
			if (!rect.width || !rect.height ||
				rect.right <= Math.max(0, sliderRect.left) || rect.left >= Math.min(view.innerWidth, sliderRect.right) ||
				rect.bottom <= Math.max(0, sliderRect.top) || rect.top >= Math.min(view.innerHeight, sliderRect.bottom)) continue;

			// Keep the exit layer outside the grid so the card cannot affect its rows.
			const exit = slider.ownerDocument.createElement("div");
			exit.dataset.fadingCard = card.dataset.cardId;
			Object.assign(exit.style, {
				position: "absolute",
				gridArea: "auto",
				pointerEvents: "none",
				left: `${rect.left - sliderRect.left}px`,
				top: `${rect.top - sliderRect.top}px`,
				width: `${rect.width}px`,
				height: `${rect.height}px`
			});
			card.classList.remove("is-previous", "is-next");
			card.classList.add("is-fading");
			Object.assign(card.style, {
				left: "0",
				top: "0",
				width: "100%",
				height: "100%"
			});
			exit.append(card);
			slider.append(exit);
			exit.animate([{ opacity: 1 }, { opacity: 0 }], {
				duration: 500, easing: "ease-out", fill: "forwards"
			}).finished.then(() => exit.remove(), () => exit.remove());
		}
		for (const exit of slider.querySelectorAll("[data-fading-card]")) {
			if (!activeIds.has(exit.dataset.fadingCard)) fading.add(exit);
		}
	}
	slider.dataset.actorUuid = nextSlider.dataset.actorUuid;
	for (const node of [...slider.childNodes]) {
		if (!fading.has(node)) node.remove();
	}
	slider.prepend(...nextSlider.childNodes);
}

async function animateHealedTrack(panel, escape, actor, outgoing, active) {
	rotatingPanels.add(panel);
	cleansingPanels.add(panel);
	try {
		const shownNext = panel.querySelector(".mg-debuff-card.is-next")?.dataset.cardId;
		const shownPrevious = panel.querySelector(".mg-debuff-card.is-previous")?.dataset.cardId;
		const next = active.find(({ id }) => id === shownNext);
		const previous = active.find(({ id }) => id === shownPrevious);
		const replacement = next ?? previous ?? active[0];
		if (replacement) {
			await rotateCards(panel, escape, !next && previous ? -1 : 1, actor, replacement.id, true);
		} else {
			const animation = outgoing.animate([{ opacity: 1 }, { opacity: 0 }], {
				duration: 500, easing: "ease-out", fill: "forwards"
			});
			await animation.finished.catch(() => {});
			refreshPanel(panel, escape, true);
			// Keep a healed card hidden during the player slot's collapse.
			if (activeDebuffs(actor).some(({ id }) => id === outgoing.dataset.cardId)) animation.cancel();
		}
	} finally {
		cleansingPanels.delete(panel);
		rotatingPanels.delete(panel);
		refreshPanel(panel, escape, true);
	}
}

function refreshPanel(panel, escape, revealCleanse = false) {
	if (!revealCleanse && cleansingPanels.has(panel)) return;
	const focused = panel.ownerDocument.activeElement;
	const buttons = [...panel.querySelectorAll("button")];
	const focusIndex = buttons.indexOf(focused);
	const context = panel.dataset.mgDebuffs;
	const director = context === "director";
	const actor = getActor(context);
	const slot = panel.querySelector(".mg-debuff-card-slot");
	const slider = panel.querySelector(".mg-debuff-slider");
	const primary = slider?.querySelector("[data-card-id]:not([aria-hidden])");
	const reducedMotion = panel.ownerDocument.defaultView.matchMedia("(prefers-reduced-motion: reduce)").matches;
	if (!revealCleanse && !reducedMotion && !rotatingPanels.has(panel) && actor && slot?.classList.contains("is-open") &&
		slider?.dataset.actorUuid === actor.uuid && primary?.getBoundingClientRect().height &&
		TRACK_DEBUFFS.has(primary.dataset.cardId)) {
		const active = activeDebuffs(actor);
		if (!active.some(({ id }) => id === primary.dataset.cardId)) {
			animateHealedTrack(panel, escape, actor, primary, active).catch(console.error);
			return;
		}
	}
	const contents = renderContents(actor, context, escape);
	if (slot) {
		const template = panel.ownerDocument.createElement("template");
		template.innerHTML = contents;
		const nextSlot = template.content.querySelector(".mg-debuff-card-slot");
		const isOpen = nextSlot.classList.contains("is-open");
		const wasOpen = slot.classList.contains("is-open");
		const startHeight = slot.getBoundingClientRect().height;
		if (isOpen || director) {
			const nextSlider = nextSlot.querySelector(".mg-debuff-slider");
			replaceSliderCards(slider, nextSlider, template, reducedMotion);
			slot.querySelector(".mg-debuff-controls")?.remove();
			const controls = nextSlot.querySelector(".mg-debuff-controls");
			if (controls) slider.after(controls);
		}
		slot.classList.toggle("is-open", isOpen);
		slot.inert = !isOpen && !director;
		if (wasOpen !== isOpen) {
			cardSlotAnimations.get(slot)?.cancel();
			const endHeight = slot.getBoundingClientRect().height;
			if (!reducedMotion && startHeight !== endHeight) {
				const animation = slot.animate([
					{ height: `${startHeight}px` },
					{ height: `${endHeight}px` }
				], { duration: 500, easing: "ease-in-out" });
				cardSlotAnimations.set(slot, animation);
				animation.finished.then(() => cardSlotAnimations.delete(slot), () => {});
			}
		}
		for (const selector of [".mg-debuff-reveal", ".mg-debuff-reveal-body"]) {
			panel.querySelector(selector).replaceWith(template.content.querySelector(selector));
		}
		if (director) {
			panel.querySelector(".mg-debuff-selection").replaceWith(template.content.querySelector(".mg-debuff-selection"));
		}
	} else {
		panel.innerHTML = contents;
	}
	if (focusIndex >= 0) {
		panel.querySelectorAll("button")[focusIndex]?.focus({ preventScroll: true });
	}
}

export function restoreDebuffPanel(root, previous, escape) {
	const panel = root.querySelector(".mg-debuffs");
	if (previous && panel && previous.dataset.mgDebuffs === panel.dataset.mgDebuffs) {
		panel.replaceWith(previous);
		refreshPanel(previous, escape);
	}
}

async function rotateCards(panel, escape, direction, actor, nextId, revealCleanse = false) {
	const view = panel.ownerDocument.defaultView;
	if (view.matchMedia("(prefers-reduced-motion: reduce)").matches) {
		focusedCards.set(actor.uuid, nextId);
		refreshPanel(panel, escape, revealCleanse);
		return;
	}

	const outgoing = panel.querySelector("[data-card-id]:not([aria-hidden])");
	const outgoingText = outgoing?.querySelector("p");
	if (outgoingText) {
		const heading = outgoing.querySelector(".mg-debuff-card-heading");
		const fullTop = heading.offsetTop;
		const fullHeight = view.getComputedStyle(outgoing).height;
		outgoingText.hidden = true;
		const compactHeight = view.getComputedStyle(outgoing).height;
		const compactTop = heading.offsetTop;
		outgoingText.hidden = false;
		outgoing.style.overflow = "hidden";
		const duration = 220;
		const shrink = outgoing.animate([{ height: fullHeight }, { height: compactHeight }], {
			duration, easing: "ease-in-out", fill: "forwards"
		});
		const exit = outgoingText.animate([
			{ opacity: 1, transform: "translateY(0)" },
			{ opacity: 0, transform: "translateY(.5rem)" }
		], { duration, easing: "ease-in", fill: "forwards" });
		const centerHeading = heading.animate([
			{ transform: "translateY(0)" },
			{ transform: `translateY(${compactTop - fullTop}px)` }
		], { duration, easing: "ease-in-out", fill: "forwards" });
		await Promise.allSettled([shrink.finished, exit.finished, centerHeading.finished]);
		outgoingText.hidden = true;
		shrink.cancel();
		exit.cancel();
		centerHeading.cancel();
		outgoing.style.removeProperty("overflow");
	}
	if (!outgoing?.isConnected || getActor(panel.dataset.mgDebuffs)?.uuid !== actor.uuid) return;

	const previous = new Map();
	for (const card of panel.querySelectorAll("[data-card-id]:not(.is-fading)")) {
		previous.set(card.dataset.cardId, {
			card,
			rect: card.getBoundingClientRect(),
			layer: Number(view.getComputedStyle(card).zIndex) || 0
		});
	}
	focusedCards.set(actor.uuid, nextId);
	refreshPanel(panel, escape, revealCleanse);

	const incoming = panel.querySelector("[data-card-id]:not([aria-hidden])");
	const incomingText = incoming?.querySelector("p");
	if (incomingText) incomingText.hidden = true;
	const rotations = [];
	const duration = 480;
	const timing = { duration, easing: "cubic-bezier(.4, 0, .2, 1)" };
	const slider = panel.querySelector(".mg-debuff-slider");
	const sliderRect = slider.getBoundingClientRect();
	for (const card of panel.querySelectorAll("[data-card-id]")) {
		const before = previous.get(card.dataset.cardId);
		previous.delete(card.dataset.cardId);
		const after = card.getBoundingClientRect();
		if (!after.width || !after.height) continue;
		const style = view.getComputedStyle(card);
		const resting = style.transform === "none" ? "" : style.transform;
		const layer = Number(style.zIndex) || 0;
		const x = before ? before.rect.left + (before.rect.width - after.width) / 2 - after.left : direction * 24;
		const y = before ? before.rect.top + (before.rect.height - after.height) / 2 - after.top : 0;
		const scaleX = before ? before.rect.width / after.width : .9;
		const scaleY = before ? before.rect.height / after.height : .9;
		const pose = (left, top, width, height) =>
			`translate(${left}px, ${top}px) scale(${width}, ${height}) ${resting}`;
		rotations.push(card.animate([
			{ transform: pose(x, y, scaleX, scaleY) },
			{ transform: pose(0, 0, 1, 1) }
		], timing).finished);
		// Counter the card's scale so the icon and name retain their size.
		const headingFrames = Array.from({ length: 21 }, (_, index) => {
			const progress = index / 20;
			const width = scaleX + (1 - scaleX) * progress;
			const height = scaleY + (1 - scaleY) * progress;
			return { transform: `scale(${1 / width}, ${1 / height})` };
		});
		rotations.push(card.querySelector(".mg-debuff-card-heading").animate(headingFrames, timing).finished);
		if (before && before.layer !== layer) {
			card.animate([
				{ zIndex: before.layer },
				{ zIndex: layer }
			], { duration, easing: "steps(2, end)" });
		}
	}
	// Let the old outer card finish leaving even after it drops out of the visible set.
	for (const { card, rect } of previous.values()) {
		card.setAttribute("aria-hidden", "true");
		Object.assign(card.style, {
			position: "absolute",
			gridArea: "auto",
			left: `${rect.left - sliderRect.left}px`,
			top: `${rect.top - sliderRect.top}px`,
			width: `${rect.width}px`,
			height: `${rect.height}px`,
			pointerEvents: "none"
		});
		slider.prepend(card);
		const travel = -direction * (rect.width + 6);
		const leaving = card.animate([
			{ transform: "translateX(0)", opacity: 1 },
			{ transform: `translateX(${travel * .6}px)`, opacity: 1, offset: .6 },
			{ transform: `translateX(${travel}px)`, opacity: 0 }
		], { ...timing, fill: "forwards" });
		rotations.push(leaving.finished.finally(() => card.remove()));
	}
	await Promise.allSettled(rotations);
	if (!incomingText || !incoming.isConnected) return;

	const compactHeight = view.getComputedStyle(incoming).height;
	const heading = incoming.querySelector(".mg-debuff-card-heading");
	const compactTop = heading.offsetTop;
	incomingText.hidden = false;
	const fullHeight = view.getComputedStyle(incoming).height;
	const headingShift = compactTop - heading.offsetTop;
	incoming.style.overflow = "hidden";
	const durationGrow = 360;
	const grow = incoming.animate([{ height: compactHeight }, { height: fullHeight }], {
		duration: durationGrow, easing: "ease-in-out"
	});
	const liftHeading = heading.animate([
		{ transform: `translateY(${headingShift}px)` },
		{ transform: "translateY(0)" }
	], { duration: durationGrow, easing: "ease-in-out" });
	const enter = incomingText.animate([
		{ opacity: 0, transform: "translateY(.5rem)" },
		{ opacity: 1, transform: "translateY(0)" }
	], { delay: 90, duration: 270, easing: "ease-out", fill: "backwards" });
	await Promise.allSettled([grow.finished, liftHeading.finished, enter.finished]);
	incoming.style.removeProperty("overflow");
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
				if (rotatingPanels.has(panel)) return;
				if (debuff) await changeDebuff(actor, debuff, "toggle");
				if (cleanse) {
					if (isAutomaticTrackDebuff(actor, cleanse)) return;
					const active = activeDebuffs(actor);
					const index = active.findIndex(({ id }) => id === cleanse);
					const next = active[index + 1];
					const replacement = next ?? active[index - 1];
					if (index < 0 || !replacement) {
						await changeDebuff(actor, cleanse, "cleanse");
						return;
					}

					// Keep the current cards in place while the flag update refreshes other panels.
					rotatingPanels.add(panel);
					cleansingPanels.add(panel);
					try {
						await changeDebuff(actor, cleanse, "cleanse");
						if (getActor(panel.dataset.mgDebuffs)?.uuid !== actor.uuid ||
							activeDebuffs(actor).some(({ id }) => id === cleanse)) return;
						await rotateCards(panel, escape, next ? 1 : -1, actor, replacement.id, true);
					} finally {
						cleansingPanels.delete(panel);
						rotatingPanels.delete(panel);
						refreshPanel(panel, escape);
					}
				}
				if (step) {
					const active = activeDebuffs(actor);
					if (active.length < 2) return;
					const index = (focusedIndex(actor, active) + Number(step) + active.length) % active.length;
					rotatingPanels.add(panel);
					try {
						await rotateCards(panel, escape, Number(step), actor, active[index].id);
					} finally {
						rotatingPanels.delete(panel);
					}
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
export function isDebuffActorUpdate(changes) {
	const path = `flags.${SYSTEM}.${ACTIVE}`;
	return !!changes.flags?.[SYSTEM]?.[ACTIVE] ||
		Object.keys(changes).some(key => key === path || key.startsWith(`${path}.`));
}

Hooks.on("updateActor", (actor, changes) => {
	if (isDebuffActorUpdate(changes) || changes.system?.strain ||
		Object.keys(changes).some(key => key === "system.strain" || key.startsWith("system.strain."))) {
		refreshPanels();
	}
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
