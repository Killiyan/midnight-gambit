export const MG_FITTING_TIERS = [1, 2, 3, 4];
export const MG_FITTING_COLORS = {
	red: "Red", blue: "Blue", black: "Black / Grey", purple: "Purple", green: "Green", white: "White"
};
export const MG_ENHANCEMENT_SLOTS = ["prefix", "suffix"];

const MG_FITTING_GEM_NAMES = {
	red: "Red", blue: "Blue", black: "Black", purple: "Purple", green: "Green", white: "White"
};
const MG_FITTING_ART_PATH = "systems/midnight-gambit/assets/images/Items/Upgrades";
const MG_ENHANCEMENT_IMAGE = `${MG_FITTING_ART_PATH}/enhancement.png`;

export function getEnhancementImage(image) {
	const path = String(image ?? "").trim();
	return path && path !== "icons/svg/item-bag.svg" &&
		path !== "systems/midnight-gambit/assets/images/items.jpg" ? path : MG_ENHANCEMENT_IMAGE;
}

export function normalizeFittingTier(value) {
	const tier = Number(value);
	return MG_FITTING_TIERS.includes(tier) ? tier : 1;
}

export function normalizeFittingColor(value) {
	return Object.hasOwn(MG_FITTING_GEM_NAMES, value) ? value : "red";
}

export function getFittingImage(tier, color) {
	const frameTier = normalizeFittingTier(tier);
	const gem = MG_FITTING_GEM_NAMES[normalizeFittingColor(color)];
	return `${MG_FITTING_ART_PATH}/T${frameTier}-${gem}.png`;
}
