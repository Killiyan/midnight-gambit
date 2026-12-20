export const MG_FITTING_TIERS = [1, 2, 3, 4];
export const MG_FITTING_COLORS = { red: "Red", blue: "Blue", black: "Black / Grey" };
export const MG_ENHANCEMENT_SLOTS = { prefix: "Prefix", suffix: "Suffix" };

const MG_FITTING_GEM_NAMES = { red: "Red", blue: "Blue", black: "Black" };
const MG_FITTING_ART_PATH = "systems/midnight-gambit/assets/images/Items/Upgrades";

export function normalizeFittingTier(value) {
	const tier = Number(value);
	return MG_FITTING_TIERS.includes(tier) ? tier : 1;
}

export function normalizeFittingColor(value) {
	return Object.hasOwn(MG_FITTING_GEM_NAMES, value) ? value : "red";
}

export function normalizeEnhancementSlot(value) {
	return Object.hasOwn(MG_ENHANCEMENT_SLOTS, value) ? value : "prefix";
}

export function getFittingImage(tier, color) {
	// T4 uses the T3 frame until it has dedicated artwork.
	const frameTier = Math.min(normalizeFittingTier(tier), 3);
	const gem = MG_FITTING_GEM_NAMES[normalizeFittingColor(color)];
	return `${MG_FITTING_ART_PATH}/T${frameTier}-${gem}.png`;
}
