import { MG_ENHANCEMENT_SLOTS, getEnhancementImage, getFittingImage, normalizeFittingTier } from "./gear-upgrade-options.js";

const GEAR_TYPES = new Set(["weapon", "armor", "misc"]);
const pending = new WeakMap();

export function mgGetGearUpgrades(item) {
  const entries = item?.system?.gearUpgrades;
  return Array.isArray(entries) ? entries : [];
}

export function mgRenderGearUpgradeTags(item) {
  const escape = Handlebars.escapeExpression;
  return mgGetGearUpgrades(item).map(upgrade => {
    const effect = new DOMParser().parseFromString(upgrade.system.description ?? "", "text/html")
      .body.textContent.replace(/\s+/g, " ").trim();
    return `<span class="item-tag tag" data-upgrade-effect="${escape(effect)}">${escape(upgrade.name)}</span>`;
  });
}

function getAvailableUpgradeSlot(system, entries) {
  // Keep the existing enhancement slot IDs for saved gear, but allocate them automatically.
  const slots = system.upgradeType === "enhancement"
    ? MG_ENHANCEMENT_SLOTS
    : [`T${normalizeFittingTier(system.tier)}`];
  return slots.find(slot => !entries.some(entry => entry.slot === slot)) ?? null;
}

export async function mgChooseGearForUpgrade(actor, source) {
  if (!actor.isOwner || source?.type !== "upgrade" || source.parent !== actor) return false;

  const targets = actor.items.filter(item =>
    GEAR_TYPES.has(item.type) && item.system.equipped &&
    getAvailableUpgradeSlot(source.system, mgGetGearUpgrades(item)) !== null
  );
  if (!targets.length) {
    ui.notifications.warn("No equipped items have an open slot for this upgrade.");
    return false;
  }

  const escape = Handlebars.escapeExpression;
  const gearId = await Dialog.wait({
    title: `Equip ${escape(source.name)}`,
    content: `<form class="mg-form">
      <label class="form-group">
        <span>Equipped Item</span>
        <select name="gearId">
          ${targets.map(item => `<option value="${escape(item.id)}">${escape(item.name)}</option>`).join("")}
        </select>
      </label>
    </form>`,
    buttons: {
      equip: { label: "Equip", callback: html => html.find('[name="gearId"]').val() },
      cancel: { label: "Cancel", callback: () => null }
    },
    default: "equip",
    close: () => null
  });

  if (!targets.some(item => item.id === gearId)) return false;
  return mgInstallGearUpgrade(actor, gearId, source);
}

function queueUpgradeChange(actor, change) {
  const previous = pending.get(actor) ?? Promise.resolve();
  const result = previous.catch(() => {}).then(change);
  pending.set(actor, result);
  return result.finally(() => {
    if (pending.get(actor) === result) pending.delete(actor);
  });
}

export function mgInstallGearUpgrade(actor, gearId, source) {
  return queueUpgradeChange(actor, async () => {
    const gear = actor.items.get(gearId);
    if (!actor.isOwner || !GEAR_TYPES.has(gear?.type)) return false;
    if (!gear.system.equipped) {
      ui.notifications.warn("Equip this item before applying an upgrade.");
      return false;
    }

    const owned = source.parent?.documentName === "Actor";
    const upgrade = owned ? actor.items.get(source.id) : source;
    if ((owned && source.parent !== actor) || upgrade?.type !== "upgrade") return false;

    const quantity = Number(upgrade.system.quantity ?? 1);
    if (owned && (!Number.isSafeInteger(quantity) || quantity < 1)) {
      ui.notifications.warn("There are no copies of this upgrade left.");
      return false;
    }

    const system = upgrade.toObject().system;
    const fitting = system.upgradeType !== "enhancement";
    const tier = normalizeFittingTier(system.tier);
    const entries = mgGetGearUpgrades(gear);
    const slot = getAvailableUpgradeSlot(system, entries);
    if (!slot) {
      ui.notifications.warn(fitting ? `${gear.name} already has a fitting of that tier.` : `${gear.name} already has two enhancements.`);
      return false;
    }

    const entry = {
      slot,
      name: upgrade.name,
      img: fitting ? getFittingImage(tier, system.gemColor) : getEnhancementImage(system.enhancementImage || upgrade.img),
      system: { ...system, ...(!fitting && { slot }), quantity: 1, favorite: false }
    };
    const next = [...entries, entry].sort((a, b) => {
      // Fittings remain ordered by tier; enhancements retain their installation order.
      const rank = entry => entry.system.upgradeType === "enhancement" ? 5 : normalizeFittingTier(entry.system.tier);
      return rank(a) - rank(b);
    });
    const change = { "system.gearUpgrades": next };

    if (owned && quantity > 1) {
      await actor.updateEmbeddedDocuments("Item", [
        { _id: gear.id, ...change },
        { _id: upgrade.id, "system.quantity": quantity - 1 }
      ]);
      return true;
    }

    await gear.update(change, { render: false });
    if (owned) {
      try {
        await upgrade.delete();
      } catch (error) {
        await gear.update({ "system.gearUpgrades": entries });
        throw error;
      }
    }
    return true;
  });
}

export function mgRemoveGearUpgrade(actor, gearId, slot) {
  return queueUpgradeChange(actor, async () => {
    const gear = actor.items.get(gearId);
    if (!actor.isOwner || !GEAR_TYPES.has(gear?.type)) return false;
    const entries = mgGetGearUpgrades(gear);
    const entry = entries.find(upgrade => upgrade.slot === slot);
    if (!entry) return false;
    const enhancement = entry.system.upgradeType === "enhancement";
    if (enhancement && !await Dialog.confirm({
      title: "Remove Enhancement",
      content: `<p>Permanently remove <strong>${Handlebars.escapeExpression(entry.name)}</strong>?</p>`,
      defaultYes: false,
      rejectClose: false
    })) return false;

    const change = { "system.gearUpgrades": entries.filter(upgrade => upgrade !== entry) };
    if (enhancement) {
      await gear.update(change, { render: false });
      return true;
    }

    const [returned] = await actor.createEmbeddedDocuments("Item", [{
      type: "upgrade", name: entry.name, img: entry.img, system: entry.system
    }], { render: false });
    if (!returned) return false;
    try {
      await gear.update(change, { render: false });
    } catch (error) {
      await returned.delete();
      throw error;
    }
    return true;
  });
}

export function mgSetFittingFractured(actor, gearId, slot, fractured) {
  return queueUpgradeChange(actor, async () => {
    const gear = actor.items.get(gearId);
    if (!actor.isOwner || !GEAR_TYPES.has(gear?.type)) return false;
    const entries = mgGetGearUpgrades(gear);
    const fitting = entries.find(entry => entry.slot === slot && entry.system.upgradeType !== "enhancement");
    if (!fitting) return false;

    await gear.update({
      "system.gearUpgrades": entries.map(entry => entry === fitting
        ? { ...entry, system: { ...entry.system, fractured } }
        : entry)
    }, { render: false });
    return true;
  });
}
