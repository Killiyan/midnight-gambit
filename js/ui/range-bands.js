const SCOPE = "midnight-gambit";
const SHORT_RANGE = 2;
const PRESETS = {
	indoors: { short: SHORT_RANGE, medium: 3, long: 4 },
	outdoors: { short: SHORT_RANGE, medium: 5, long: 8 },
	largeScale: { short: SHORT_RANGE, medium: 6, long: 10 }
};
const BANDS = ["short", "medium", "long"];
const COLORS = { short: "#A2D729", medium: "#4173BE", long: "#122137" };
let overlay = null;

/* Scene Configuration
----------------------------------------------------------------------*/
function readSettings(scene) {
	const saved = scene?.getFlag(SCOPE, "rangeBands") ?? {};
	const preset = Object.hasOwn(PRESETS, saved.preset) || saved.preset === "custom" ? saved.preset : "indoors";
	const ranges = { ...(PRESETS[preset] ?? PRESETS.indoors) };
	if (preset === "custom") {
		for (const band of BANDS) {
			const value = Number(saved[band]);
			if (Number.isSafeInteger(value) && value >= 1) ranges[band] = value;
		}
		if (!(ranges.short < ranges.medium && ranges.medium < ranges.long)) Object.assign(ranges, PRESETS.indoors);
	}
	return { enabled: saved.enabled !== false, preset, ...ranges };
}

Hooks.on("renderSceneConfig", (app, html) => {
	const root = html[0] ?? html;
	const scene = app.object;
	const tab = root.querySelector('.tab[data-tab="grid"]');
	if (!scene?.isOwner || !tab || tab.querySelector(".mg-range-band-settings")) return;
	const settings = readSettings(scene);
	const flag = `flags.${SCOPE}.rangeBands`;
	const section = document.createElement("div");
	section.className = "form-group mg-range-band-settings";
	section.innerHTML = `
		<label class="checkbox" for="mg-range-enabled">
			<input id="mg-range-enabled" type="checkbox" name="${flag}.enabled" ${settings.enabled ? "checked" : ""}> Enable Range Bands
		</label>
		<div class="mg-range-band-fields" ${settings.enabled ? "" : "hidden"}>
			<label for="mg-range-preset">Range Bands</label>
			<div class="form-fields">
				<select id="mg-range-preset" name="${flag}.preset" aria-label="Range Preset">
					<option value="indoors">Indoors</option>
					<option value="outdoors">Outdoors</option>
					<option value="largeScale">Large Scale</option>
					<option value="custom">Custom</option>
				</select>
			</div>
			<div class="form-fields">
				${BANDS.map((band, index) => `<div>
					<label for="mg-range-${band}">${band[0].toUpperCase() + band.slice(1)}</label>
					<input id="mg-range-${band}" type="number" name="${flag}.${band}" data-dtype="Number" min="${index + 1}" step="1" required value="${settings[band]}">
				</div>`).join("")}
			</div>
			<p class="notes">Cumulative grid squares from the token's edge. Range Bands are available on square grids only.</p>
		</div>`;
	tab.append(section);
	const enabled = section.querySelector("#mg-range-enabled");
	const fields = section.querySelector(".mg-range-band-fields");
	const preset = section.querySelector("#mg-range-preset");
	const inputs = BANDS.map(band => section.querySelector(`#mg-range-${band}`));
	preset.value = settings.preset;
	const validate = () => {
		const [short, medium, long] = inputs.map(input => input.valueAsNumber);
		inputs[1].setCustomValidity(medium > short ? "" : "Medium Range must be greater than Short Range.");
		inputs[2].setCustomValidity(long > medium ? "" : "Long Range must be greater than Medium Range.");
	};
	preset.addEventListener("change", () => {
		const values = PRESETS[preset.value];
		if (values) inputs.forEach((input, index) => { input.value = values[BANDS[index]]; });
		validate();
	});
	for (const input of inputs) input.addEventListener("input", () => {
		preset.value = "custom";
		validate();
	});
	const syncEnabled = () => {
		fields.hidden = !enabled.checked;
		for (const field of [preset, ...inputs]) field.disabled = !enabled.checked;
	};
	enabled.addEventListener("change", () => {
		syncEnabled();
		app.setPosition({ height: "auto" });
	});
	syncEnabled();
});

/* Local Range Band Overlay
----------------------------------------------------------------------*/
export function canShowRangeBands(token, user = game.user) {
	return Boolean(canvas.ready && token?.scene === canvas.scene && !token.isPreview &&
		token.visible && token.actor?.testUserPermission(user, "OBSERVER") &&
		canvas.scene.grid.type === CONST.GRID_TYPES.SQUARE && readSettings(canvas.scene).enabled);
}

export function rangeBandsVisible(token) {
	return overlay?.token === token && overlay?.shown === true;
}

function clearOverlay() {
	if (!overlay) return;
	const { graphics, ticker } = overlay;
	overlay = null;
	ticker.remove(updateOverlay);
	if (!graphics.destroyed) graphics.destroy();
}

// Draw the glow as inward-only strips, leaving the rest of the map transparent.
function drawBand(graphics, x, y, width, height, thickness, color) {
	const steps = 8;
	const step = thickness / steps;
	for (let i = 0; i < steps; i++) {
		const inset = i * step;
		const w = width - 2 * inset;
		const h = height - 2 * inset;
		graphics.beginFill(color, 0.78 * (1 - i / steps) ** 2);
		graphics.drawRect(x + inset, y + inset, w, step);
		graphics.drawRect(x + inset, y + height - inset - step, w, step);
		graphics.drawRect(x + inset, y + inset + step, step, h - 2 * step);
		graphics.drawRect(x + width - inset - step, y + inset + step, step, h - 2 * step);
		graphics.endFill();
	}
}

function updateOverlay() {
	if (!overlay) return;
	const { token, graphics, ticker } = overlay;
	const hudToken = canvas.hud.token.object;
	// Foundry clears the HUD during keyboard movement; a controlled token retains its bands.
	const focused = hudToken === token || (!hudToken && token.controlled);
	if (!canShowRangeBands(token) || !focused || graphics.destroyed || !token.parent) {
		clearOverlay();
		return;
	}
	const size = canvas.dimensions.size;
	const { short, medium, long } = readSettings(canvas.scene);
	const geometry = [size, token.w, token.h, short, medium, long].join(":");
	if (geometry !== overlay.geometry) {
		overlay.geometry = geometry;
		graphics.clear();
		const values = { short, medium, long };
		for (const band of [...BANDS].reverse()) {
			const extent = values[band] * size;
			drawBand(graphics, -extent, -extent, token.w + 2 * extent, token.h + 2 * extent, size * 0.16, overlay.colors[band]);
		}
	}
	graphics.position.set(token.x, token.y);
	const change = overlay.reducedMotion ? 1 : ticker.deltaMS / 250;
	graphics.alpha = Math.max(0, Math.min(1, graphics.alpha + (overlay.shown ? change : -change)));
	if (!overlay.shown && graphics.alpha === 0) clearOverlay();
}

export function toggleRangeBands(token) {
	if (!canShowRangeBands(token)) return;
	if (overlay?.token === token) {
		overlay.shown = !overlay.shown;
		return;
	}
	clearOverlay();
	const styles = getComputedStyle(document.documentElement);
	const colors = Object.fromEntries(BANDS.map(band => {
		const color = styles.getPropertyValue(`--mg-range-${band}`).trim() || COLORS[band];
		return [band, Number.parseInt(color.replace("#", ""), 16)];
	}));
	const graphics = new PIXI.Graphics();
	graphics.eventMode = "none";
	graphics.interactive = false;
	graphics.alpha = 0;
	// Do not insert into the placeables container, which must contain only Tokens.
	canvas.tokens.addChildAt(graphics, 0);
	overlay = { token, graphics, colors, shown: true, ticker: canvas.app.ticker,
		reducedMotion: window.matchMedia("(prefers-reduced-motion: reduce)").matches };
	overlay.ticker.add(updateOverlay);
	updateOverlay();
}

Hooks.on("canvasTearDown", clearOverlay);
Hooks.on("deleteToken", document => { if (overlay?.token.document === document) clearOverlay(); });
Hooks.on("updateScene", scene => { if (scene === canvas.scene && overlay) updateOverlay(); });
