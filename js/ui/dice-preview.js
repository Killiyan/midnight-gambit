import { DICE_SHAPES, planDiceRoll, rotate, stepDice, tossDie } from "./dice-tray.js";

/* Dice Appearance and Rendering Constants
==============================================================================================================================================*/
// SIZE is face texture resolution. Change the displayed die size in createDiceTray instead.
const SIZE = 250;
const ROOT = "systems/midnight-gambit/assets/images/";
// Raise the lift for a more side-on view. The d4 has its own camera tilt.
const CAMERA_LIFT = 0.24;
const D4_CAMERA_LIFT = 0.6;
const cameraLift = die => die.sides === 4 ? D4_CAMERA_LIFT : CAMERA_LIFT;
// Tune kept-result color, halo sizes, and the border’s lap time in milliseconds.
const KEPT_GLOW = "#A2D729";
const KEPT_NUMBER_GLOW = [14, 6]; // Outer halo, then brighter inner halo (px).
const KEPT_BORDER_GLOW = [18, 7]; // Outer halo, then brighter inner halo (px).
const KEPT_BORDER_PERIOD = 3800;

const ACE_GLYPH = "\uE012";
const ACE_ASPECT_RATIO = 101 / 119;

/* ACE Glyph and Face Backgrounds
==============================================================================================================================================*/
// Adjust image crop and d6 wrap here. ACE scaling corrects for the dimensions of the physical face.
function scaleAceMark(ink, face, angle, glyphWidth, glyphHeight, aspectRatio = ACE_ASPECT_RATIO) {
  const origin = face([0, 0]);
  const axisLength = point => Math.hypot(...face(point).map((component, i) => component - origin[i]));
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const width = glyphWidth * axisLength([cos, sin]);
  const height = glyphHeight * axisLength([-sin, cos]);
  if (width <= 0 || height <= 0) return;
  const correction = aspectRatio / (width / height);
  ink.scale(Math.min(1, correction), Math.min(1, 1 / correction));
}

// Column, row, and clockwise quarter turns for faces 1–6 on the unfolded cube.
const D6_FILIGREE_NET = [[1, 3, 0], [2, 2, 1], [1, 2, 0], [1, 0, 0], [0, 2, -1], [1, 1, 2]];

function drawFiligree(ctx, image, faceCount, index, perFace) {
  ctx.save();
  ctx.globalAlpha = 1;
  if (perFace) {
    const tile = Math.min(image.width, image.height);
    ctx.drawImage(image, (image.width - tile) / 2, (image.height - tile) / 2,
      tile, tile, 0, 0, SIZE, SIZE);
  } else if (faceCount === 6) {
    const [column, row, turns] = D6_FILIGREE_NET[index];
    const tile = Math.min(image.width / 3, image.height / 4);
    const x = (image.width - tile * 3) / 2 + column * tile;
    const y = (image.height - tile * 4) / 2 + row * tile;
    ctx.translate(SIZE / 2, SIZE / 2);
    ctx.rotate(turns * Math.PI / 2);
    ctx.drawImage(image, x, y, tile, tile, -SIZE / 2, -SIZE / 2, SIZE, SIZE);
  } else {
    const zoomedFace = faceCount === 4 || faceCount >= 8;
    const tile = Math.min(image.width, image.height) / (zoomedFace ? 2 : 1);
    const offset = index / (faceCount - 1);
    const x = zoomedFace ? (image.width - tile) / 2 : (image.width - tile) * offset;
    ctx.drawImage(image, x, (image.height - tile) * offset,
      tile, tile, 0, 0, SIZE, SIZE);
  }
  ctx.restore();
}

/* Fonts and Image Loading
==============================================================================================================================================*/
// Load the kit glyph with a numeral fallback, and resolve missing images to null.
async function loadAceFont() {
  const probe = document.createElement("i");
  probe.className = "fa-kit fa-ace";
  document.body.append(probe);
  const style = getComputedStyle(probe, "::before");
  const computedFamily = style.fontFamily;
  const computedWeight = style.fontWeight;
  probe.remove();

  const kit = Array.from(document.fonts).find(face => /font awesome kit/i.test(face.family));
  const family = (kit?.family ?? computedFamily.split(",")
    .find(value => /font awesome kit/i.test(value)) ?? "Font Awesome Kit")
    .trim().replace(/^["']|["']$/g, "");
  const weight = kit?.weight.split(" ")[0] ?? computedWeight;
  const font = `${weight} 142px "${family}"`;
  const loaded = await document.fonts.load(font, ACE_GLYPH).catch(() => []);
  return loaded.length ? font : null;
}

function loadImage(path) {
  return new Promise(resolve => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => resolve(null);
    image.src = path;
  });
}

/* Campaign Defaults and Player Permissions
==============================================================================================================================================*/
// Edit the built-in colors, image defaults, and settings here. Personal designs are stored on the User document.
const DEFAULT_DICE_DESIGN = {image: "", number: "#ffeedb", border: "#4775ad", numberShadow: false, perFace: false, aceImage: ""};
const DICE_DESIGN_FLAG = "diceDesign";
const WORLD_DICE_DESIGN = "defaultDiceDesign";
const ALLOW_PLAYER_DICE_DESIGNS = "allowPlayerDiceDesigns";

export function canUsePersonalDiceDesign(user = game.user) {
  return !!user && (user.isGM || game.settings.get("midnight-gambit", ALLOW_PLAYER_DICE_DESIGNS));
}

Hooks.once("init", () => {
  game.settings.register("midnight-gambit", ALLOW_PLAYER_DICE_DESIGNS, {
    name: "Allow Player Dice Designs",
    hint: "When disabled, players use the campaign dice style and cannot edit their personal design.",
    scope: "world", config: true, type: Boolean, default: true,
    onChange: () => {
      const allowed = canUsePersonalDiceDesign();
      for (const section of document.querySelectorAll("[data-mg-personal-dice-section]")) {
        section.hidden = !allowed;
      }
      if (!allowed) diceDesignDialog?.close();
    }
  });
  game.settings.register("midnight-gambit", WORLD_DICE_DESIGN, {
    scope: "world", config: false, type: Object, default: DEFAULT_DICE_DESIGN
  });
  game.settings.registerMenu("midnight-gambit", WORLD_DICE_DESIGN, {
    name: "Default Dice Style",
    label: "Default Dice Style",
    hint: "Set the campaign dice style and ACE image.",
    icon: "fas fa-dice-d20",
    restricted: true,
    type: class extends FormApplication {
      render() {
        if (game.user.isGM) openDiceDesign(true);
        return this;
      }
    }
  });
});
/* Dice Artwork Cache
==============================================================================================================================================*/
// Each client keeps a limited cache of rendered face sets keyed by the roller’s design and die type.
let defaultFiligree;
let customFiligree;
const artworkCache = new Map();
const ARTWORK_CACHE_LIMIT = 16;

function getCachedArtwork(design, faceSet) {
  const key = JSON.stringify([faceSet, design]);
  let entry = artworkCache.get(key);
  artworkCache.delete(key);
  if (!entry) {
    entry = createArtwork(design, faceSet).catch(error => {
      if (artworkCache.get(key) === entry) artworkCache.delete(key);
      throw error;
    });
  }
  artworkCache.set(key, entry);
  if (artworkCache.size > ARTWORK_CACHE_LIMIT) {
    artworkCache.delete(artworkCache.keys().next().value);
  }
  return entry;
}

/* Effective Dice Design
==============================================================================================================================================*/
// Choose the roller’s allowed personal design or the campaign defaults. ACE art comes from the campaign.
function getDiceDesign(user = game.user, campaign = false) {
  const world = game.settings.get("midnight-gambit", WORLD_DICE_DESIGN);
  const personal = !campaign && canUsePersonalDiceDesign(user) ? user.getFlag("midnight-gambit", DICE_DESIGN_FLAG) : null;
  const saved = personal ?? world;
  const color = (value, fallback) => /^#[\da-f]{6}$/i.test(value ?? "") ? value : fallback;
  return {
    image: typeof saved?.image === "string" ? saved.image : "",
    number: color(saved?.number, DEFAULT_DICE_DESIGN.number),
    border: color(saved?.border, DEFAULT_DICE_DESIGN.border),
    numberShadow: saved?.numberShadow === true,
    perFace: saved?.perFace === true,
    aceImage: typeof world?.aceImage === "string" ? world.aceImage : ""
  };
}

function loadCustomFiligree(path) {
  if (!path) return Promise.resolve(null);
  if (customFiligree?.path !== path) {
    const image = loadImage(path).then(result => {
      if (!result && customFiligree?.image === image) customFiligree = null;
      return result;
    });
    customFiligree = {path, image};
  }
  return customFiligree.image;
}

/* Face Texture Generation
==============================================================================================================================================*/
// Build one die type at a time. Face images and marks remain separate so shadows and kept effects can be drawn independently.
async function createArtwork(design, faceSet) {
  defaultFiligree ??= loadImage(ROOT + "filigree-vert-blue.png");
  const [filigree, aceFont, aceImage] = await Promise.all([
    loadCustomFiligree(design.image).then(image => image ?? defaultFiligree),
    loadAceFont(),
    design.aceImage ? loadImage(design.aceImage) : null,
    document.fonts.load("bold 96px tiller").catch(() => [])
  ]);

  const percentile = faceSet.startsWith("percentile");
  const shape = DICE_SHAPES[percentile ? 10 : faceSet];
  return shape.faces.map((_, index) => {
    const texture = document.createElement("canvas");
    texture.width = texture.height = SIZE;
    const ctx = texture.getContext("2d");
    ctx.fillStyle = "#1A2E4C";
    ctx.fillRect(0, 0, SIZE, SIZE);
    if (filigree) drawFiligree(ctx, filigree, shape.faces.length, index, design.perFace);
    const corners = shape.corners?.[index];
    const marks = (corners ?? [index]).map((labelIndex, corner) => {
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = SIZE;
      const ink = canvas.getContext("2d");
      ink.fillStyle = design.number;
      const useAce = labelIndex === shape.faces.length - 1 && (aceFont || aceImage) &&
        (!percentile || faceSet === "percentileAce");
      const digit = (labelIndex + 1) % 10;
      const label = useAce ? ACE_GLYPH : !percentile ? String(labelIndex + 1)
        : faceSet === "percentileOnes" ? String(digit) : `${digit}0`;
      ink.font = useAce && aceFont ? aceFont : "bold 96px tiller, Georgia, serif";
      ink.textAlign = "left";
      ink.textBaseline = "alphabetic";
      const {actualBoundingBoxLeft: left, actualBoundingBoxRight: right,
        actualBoundingBoxAscent: ascent, actualBoundingBoxDescent: descent} = ink.measureText(label);
      const angle = corners ? corner * 2 * Math.PI / 3 : 0;
      if (corners) {
        const [x, y] = shape.outline[corner];
        ink.translate(SIZE * (0.5 + 0.26 * x), SIZE * (0.5 + 0.26 * y + 0.07));
        ink.rotate(angle);
        ink.scale(0.42, 0.42);
      } else if (shape.faces.length === 8 || shape.faces.length === 20) {
        ink.translate(SIZE / 2, SIZE * (0.5 + shape.outline[1][1] / 6));
        ink.scale(0.72, 0.72);
      } else if (shape.faces.length === 10) {
        ink.translate(SIZE / 2, SIZE * 0.64);
        ink.scale(0.68, 0.68);
      } else {
        ink.translate(SIZE / 2, SIZE / 2);
      }
      if (useAce && aceImage) {
        const scale = 120 / Math.max(aceImage.width, aceImage.height);
        const width = aceImage.width * scale;
        const height = aceImage.height * scale;
        scaleAceMark(ink, shape.faces[index], angle, width, height, width / height);
        ink.drawImage(aceImage, -width / 2, -height / 2, width, height);
      } else {
        if (useAce) scaleAceMark(ink, shape.faces[index], angle, left + right, ascent + descent);
        ink.fillText(label, (left - right) / 2, (ascent - descent) / 2);
      }
      return {canvas, value: labelIndex + 1};
    });
    return {texture, marks, border: design.border, numberShadow: design.numberShadow};
  });
}

/* Ground Shadow and Face Rendering
==============================================================================================================================================*/
// Project the real die geometry onto the canvas, then paint the face, numbers, and kept-result effects.
function drawGroundShadow(ctx, die, fade, pixelScale) {
  const {p: [cx, cy, cz], q, scale} = die;
  const depth = Math.sqrt(1 - cameraLift(die) ** 2);
  const points = die.shape.vertices.map(point => {
    const [x, y, z] = rotate(q, point);
    const height = Math.max(0, cz + z * scale);
    return [cx + x * scale + height * 0.22, cy + y * scale * depth + height * 0.16];
  }).sort(([ax, ay], [bx, by]) => ax - bx || ay - by);
  const buildEdge = sorted => {
    const edge = [];
    for (const point of sorted) {
      while (edge.length > 1) {
        const [a, b] = edge.slice(-2);
        if ((b[0] - a[0]) * (point[1] - a[1]) > (b[1] - a[1]) * (point[0] - a[0])) break;
        edge.pop();
      }
      edge.push(point);
    }
    edge.pop();
    return edge;
  };
  const hull = [...buildEdge(points), ...buildEdge(points.reverse())];
  ctx.save();
  ctx.globalAlpha = fade * 0.46 / Math.max(1, cz / scale);
  ctx.fillStyle = "#050910";
  ctx.filter = `blur(${(scale * 0.12 + cz * 0.04) * pixelScale}px)`;
  ctx.beginPath();
  ctx.moveTo(...hull[0]);
  for (const point of hull.slice(1)) ctx.lineTo(...point);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function drawDie(ctx, textures, die, mark, reveal, phase, pixelScale) {
  const { p: [cx, cy, cz], q, scale, shape } = die;
  const lift = cameraLift(die);
  const depth = Math.sqrt(1 - lift ** 2);
  const view = point => {
    const [x, y, z] = rotate(q, rotate(mark, point));
    return [cx + x * scale, cy + y * scale * depth - (cz + z * scale) * lift];
  };
  const hitFaces = [];
  const trace = points => {
    ctx.beginPath();
    points.forEach(([x, y], index) => index ? ctx.lineTo(x, y) : ctx.moveTo(x, y));
    ctx.closePath();
  };
  const visible = points => {
    const [a, b, c] = points;
    return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]) > 0;
  };

  for (const corner of shape.sides) {
    const points = corner.map(view);
    if (!visible(points)) continue;
    hitFaces.push(points);
    trace(points);
    ctx.fillStyle = "#203653";
    ctx.fill();
  }

  let readableFace = -1;
  if (die.sides === 4 && die.kept && reveal > 0) {
    let bestFacing = 0;
    shape.normals.forEach((normal, index) => {
      if (index === die.value - 1) return;
      const [, y, z] = rotate(q, rotate(mark, normal));
      const facing = y * lift + z * depth;
      if (facing <= bestFacing) return;
      bestFacing = facing;
      readableFace = index;
    });
  }
  shape.faces.forEach((face, index) => {
    const points = shape.outline.map(point => view(face(point)));
    if (!visible(points)) return;
    hitFaces.push(points);
    trace(points);
    ctx.fillStyle = "#101c2d";
    ctx.fill();
    const inset = shape.outline.map(([u, v]) => view(face([u * 0.94, v * 0.94]).map(n => n * 0.997)));
    // The normal face border uses the saved style. The kept highlight is drawn separately.
    const {texture, marks, border, numberShadow} = textures[index];
    const highlighted = die.kept && reveal > 0 &&
      (die.sides === 4 ? index === readableFace : index === die.value - 1);
    const [a, b, c] = [[-1, -1], [1, -1], [-1, 1]].map(point => view(face(point)));
    ctx.save();
    trace(inset);
    ctx.clip();
    ctx.transform((b[0] - a[0]) / SIZE, (b[1] - a[1]) / SIZE,
      (c[0] - a[0]) / SIZE, (c[1] - a[1]) / SIZE, a[0], a[1]);
    ctx.drawImage(texture, 0, 0);
    if (numberShadow) {
      // Match mg-shadow() at the current canvas pixel density.
      const shadowSize = `${2 * pixelScale}px`;
      ctx.filter = `drop-shadow(${shadowSize} ${shadowSize} ${shadowSize} #000)`;
    }
    for (const {canvas, value} of marks) {
      if (highlighted && value === die.value) {
        ctx.save();
        const alpha = Math.round(255 * reveal).toString(16).padStart(2, "0");
        ctx.shadowColor = KEPT_GLOW + alpha;
        for (const blur of KEPT_NUMBER_GLOW) {
          ctx.shadowBlur = blur * pixelScale;
          ctx.drawImage(canvas, 0, 0);
        }
        ctx.restore();
      } else {
        ctx.drawImage(canvas, 0, 0);
      }
    }
    ctx.restore();
    trace(inset);
    ctx.lineWidth = 2 * scale * 3 / SIZE;
    ctx.strokeStyle = border;
    ctx.stroke();
    if (highlighted && die.sides !== 4) {
      const perimeter = inset.reduce((length, [x, y], i) => {
        const [nextX, nextY] = inset[(i + 1) % inset.length];
        return length + Math.hypot(nextX - x, nextY - y);
      }, 0);
      ctx.save();
      ctx.globalAlpha *= reveal;
      ctx.strokeStyle = KEPT_GLOW;
      ctx.lineWidth = 2 * scale * 5 / SIZE;
      ctx.lineCap = "round";
      ctx.shadowColor = KEPT_GLOW;
      ctx.setLineDash([perimeter * 0.19, perimeter * 0.81]);
      ctx.lineDashOffset = -phase * perimeter;
      for (const blur of KEPT_BORDER_GLOW) {
        ctx.shadowBlur = blur * pixelScale;
        ctx.stroke();
      }
      ctx.restore();
    }
  });
  die.hitFaces = hitFaces;
}

/* Pointer Hit Testing and Tray Bounds
==============================================================================================================================================*/
// Use visible face polygons for grabs. Visible docked sidebars define the roll and drag area.
function containsPoint(points, x, y) {
  return points.every(([ax, ay], i) => {
    const [bx, by] = points[(i + 1) % points.length];
    return (bx - ax) * (y - ay) >= (by - ay) * (x - ax);
  });
}

function visibleSidebar(selector, width) {
  const panel = document.querySelector(selector);
  if (!panel) return null;
  const style = getComputedStyle(panel);
  if (style.visibility === "hidden" || style.display === "none") return null;
  const rect = panel.getBoundingClientRect();
  return rect.width && rect.height && rect.right > 0 && rect.left < width ? rect : null;
}

function trayEdges(width) {
  const left = visibleSidebar("#mg-ui-root [data-mg-left-sidebar]", width);
  const chat = visibleSidebar("#sidebar", width);
  const initiative = visibleSidebar("#mg-initiative-sidebar:not(.is-collapsed)", width);
  return [Math.max(0, left?.right ?? 0), Math.min(width, chat?.left ?? width, initiative?.left ?? width)];
}

/* Dice Design Dialog
==============================================================================================================================================*/
// Preview a draft locally. Save commits it to the campaign setting or the current user. Reset changes the draft until saved.
let diceDesignDialog;

export function openDiceDesign(campaign = false) {
  if (campaign ? !game.user.isGM : !canUsePersonalDiceDesign()) return;
  if (diceDesignDialog) {
    diceDesignDialog.bringToTop();
    return;
  }

  const saved = getDiceDesign(game.user, campaign);
  let closed = false;
  let timer;
  let revision = 0;
  const dialog = new Dialog({
    title: campaign ? "Default Dice Style" : "Dice Design",
    content: `
      <div class="mg-dice-design">
        <canvas width="480" height="330" role="img" aria-label="Dice appearance preview"></canvas>
        <div class="mg-dice-design-fields">
          <div class="mg-dice-design-row mg-dice-design-background">
            <label id="mg-dice-image-label">Background image</label>
            <div class="mg-dice-design-image">
              <input name="image" type="text" aria-labelledby="mg-dice-image-label" placeholder="Default filigree">
              <button type="button" data-browse aria-label="Browse images" title="Browse images">
                <i class="fa-solid fa-file-image" aria-hidden="true"></i>
              </button>
            </div>
          </div>
          <div class="mg-dice-design-row">
            <label id="mg-dice-number-label">Number color</label>
            <span class="mg-dice-design-color"><span data-number-hex></span><input name="number" type="color" aria-labelledby="mg-dice-number-label"></span>
          </div>
          <div class="mg-dice-design-row">
            <label id="mg-dice-border-label">Border color</label>
            <span class="mg-dice-design-color"><span data-border-hex></span><input name="border" type="color" aria-labelledby="mg-dice-border-label"></span>
          </div>
          <div class="mg-dice-design-row">
            <label id="mg-dice-shadow-label">Number drop shadow</label>
            <span class="mg-dice-design-switch">
              <input name="numberShadow" type="checkbox" role="switch" aria-labelledby="mg-dice-shadow-label">
              <span class="mg-primary-toggle-track" aria-hidden="true"><span class="mg-primary-toggle-knob"></span></span>
            </span>
          </div>
          <div class="mg-dice-design-row">
            <label id="mg-dice-repeat-label">Repeat image on each face</label>
            <span class="mg-dice-design-switch">
              <input name="perFace" type="checkbox" role="switch" aria-labelledby="mg-dice-repeat-label">
              <span class="mg-primary-toggle-track" aria-hidden="true"><span class="mg-primary-toggle-knob"></span></span>
            </span>
          </div>
          <p data-status role="status" hidden></p>
          ${campaign ? `
          <div class="mg-dice-design-row mg-dice-design-background">
            <label id="mg-dice-ace-label">ACE image</label>
            <div class="mg-dice-design-image">
              <input name="aceImage" type="text" aria-labelledby="mg-dice-ace-label" placeholder="Default ACE icon">
              <button type="button" data-browse-ace aria-label="Browse ACE images" title="Browse ACE images">
                <i class="fa-solid fa-file-image" aria-hidden="true"></i>
              </button>
            </div>
          </div>` : ""}
          <button class="dice-reset" type="button" data-reset>Reset</button>
        </div>
        <footer>
          <button type="button" data-save>Save</button>
          <button type="button" data-cancel>Cancel</button>
        </footer>
      </div>`,
    buttons: {},
    render: html => {
      const root = html[0].querySelector(".mg-dice-design");
      const canvas = root.querySelector("canvas");
      const ctx = canvas.getContext("2d");
      const image = root.querySelector('[name="image"]');
      const aceImage = root.querySelector('[name="aceImage"]');
      const number = root.querySelector('[name="number"]');
      const border = root.querySelector('[name="border"]');
      const numberHex = root.querySelector("[data-number-hex]");
      const borderHex = root.querySelector("[data-border-hex]");
      const numberShadow = root.querySelector('[name="numberShadow"]');
      const perFace = root.querySelector('[name="perFace"]');
      const browse = root.querySelector("[data-browse]");
      const save = root.querySelector("[data-save]");
      const cancel = root.querySelector("[data-cancel]");
      const status = root.querySelector("[data-status]");
      const writeDraft = design => {
        image.value = design.image;
        if (aceImage) aceImage.value = design.aceImage;
        number.value = design.number;
        border.value = design.border;
        numberShadow.checked = design.numberShadow;
        perFace.checked = design.perFace;
      };
      writeDraft(saved);
      const readDraft = () => ({
        image: image.value.trim(), number: number.value, border: border.value,
        numberShadow: numberShadow.checked, perFace: perFace.checked,
        aceImage: aceImage ? aceImage.value.trim() : saved.aceImage
      });
      const showStatus = message => {
        status.textContent = message;
        status.hidden = !message;
      };
      const {dice, marks} = planDiceRoll([[{sides: 6, value: 4}, {sides: 6, value: 6}]], 240, 165, true);
      dice.forEach((die, i) => {
        die.scale = 38;
        die.p = [69 + i * 102, 88, 38];
        die.q = [0.08, 0.13, i ? 0.13 : -0.13, Math.sqrt(1 - 0.08 ** 2 - 2 * 0.13 ** 2)];
      });
      // Debounce image edits and ignore preview results from older drafts.
      const refresh = (delay = 0) => {
        clearTimeout(timer);
        const token = ++revision;
        const draft = readDraft();
        numberHex.textContent = draft.number.toUpperCase();
        borderHex.textContent = draft.border.toUpperCase();
        number.style.setProperty("--mg-dice-swatch", draft.number);
        border.style.setProperty("--mg-dice-swatch", draft.border);
        timer = setTimeout(async () => {
          try {
            const textures = await createArtwork(draft, "6");
            if (closed || token !== revision || !ctx) return;
            ctx.setTransform(2, 0, 0, 2, 0, 0);
            ctx.clearRect(0, 0, 240, 165);
            dice.forEach((die, i) => {
              drawGroundShadow(ctx, die, 1, 2);
              drawDie(ctx, textures, die, marks[i], 0, 0, 2);
            });
          } catch (error) {
            if (!closed && token === revision) showStatus("Could not render the dice preview.");
            console.warn("Midnight Gambit dice design preview failed", error);
          }
        }, delay);
      };
      root.addEventListener("input", event => {
        showStatus("");
        refresh(event.target === image || event.target === aceImage ? 180 : 0);
      });
      const bindPicker = (button, input) => {
        button.hidden = game.user.can?.("FILES_BROWSE") === false;
        button.addEventListener("click", () => new FilePicker({
        type: "image",
        current: input.value,
        callback: path => {
          if (closed) return;
          input.value = path;
          showStatus("");
          refresh();
        }
        }).render(true));
      };
      bindPicker(browse, image);
      if (aceImage) bindPicker(root.querySelector("[data-browse-ace]"), aceImage);
      cancel.addEventListener("click", () => dialog.close());
      root.querySelector("[data-reset]").addEventListener("click", () => {
        writeDraft(campaign ? DEFAULT_DICE_DESIGN : getDiceDesign(null));
        showStatus("");
        refresh();
      });
      save.addEventListener("click", async () => {
        const draft = readDraft();
        save.disabled = true;
        try {
          if (draft.image && !await loadCustomFiligree(draft.image)) {
            if (!closed) showStatus("Could not load that image. Choose another image or clear the field.");
            return;
          }
          if (campaign && draft.aceImage && !await loadImage(draft.aceImage)) {
            if (!closed) showStatus("Could not load the ACE image. Choose another image or clear the field.");
            return;
          }
          if (closed || (!campaign && !canUsePersonalDiceDesign()) ||
            JSON.stringify(draft) !== JSON.stringify(readDraft())) return;
          cancel.disabled = true;
          if (campaign) {
            await game.settings.set("midnight-gambit", WORLD_DICE_DESIGN, draft);
          } else {
            const {aceImage: _campaignAce, ...personal} = draft;
            await game.user.setFlag("midnight-gambit", DICE_DESIGN_FLAG, personal);
          }
          void getCachedArtwork(getDiceDesign(game.user, campaign), "6")
            .catch(error => console.warn("Midnight Gambit could not prepare saved dice artwork", error));
          if (!closed) dialog.close();
        } catch (error) {
          if (!closed) showStatus("Could not save your dice design.");
          console.warn("Midnight Gambit dice design save failed", error);
        } finally {
          save.disabled = cancel.disabled = false;
        }
      });
      refresh();
    },
    close: () => {
      closed = true;
      clearTimeout(timer);
      diceDesignDialog = null;
    }
  }, {width: 560});
  diceDesignDialog = dialog;
  dialog.render(true);
}

/* Roll Preparation and Playback
==============================================================================================================================================*/
// Translate Foundry results into physics dice, load their textures, then run playback and pointer interaction.
const activePreviews = new Set();

// 3D Roll Diagnostics
let diceDiagnosticSequence = 0;

// Compare projected positions so rolls can share the tray even after a viewport resize.
function dieFootprint(die, layout) {
  const [x, y, z] = die.p;
  return {
    x: layout.origin + x * layout.scale,
    y: (y - z * cameraLift(die)) * layout.scale,
    radius: die.scale * layout.scale * (die.kept ? 1.4 : 1.2)
  };
}

function findClearDicePosition(die, layout, olderDice, dice) {
  const {x, y, radius} = dieFootprint(die, layout);
  const overlaps = (dx, dy, obstacles) => obstacles.some(other =>
    (x + dx - other.x) ** 2 + (y + dy - other.y) ** 2 < (radius + other.radius) ** 2);
  if (!overlaps(0, 0, olderDice)) return;

  const obstacles = [...olderDice, ...dice.filter(other => other !== die)
    .map(other => dieFootprint(other, layout))];
  // Try nearby openings first and cap the search for crowded trays.
  for (let ring = 1; ring <= 6; ring++) {
    for (let direction = 0; direction < 12; direction++) {
      const angle = direction * Math.PI / 6;
      const dx = Math.cos(angle) * ring * radius;
      const dy = Math.sin(angle) * ring * radius;
      if (x + dx - radius < layout.left || x + dx + radius > layout.right ||
        y + dy - radius < 0 || y + dy + radius > layout.height ||
        overlaps(dx, dy, obstacles)) continue;
      return [die.p[0] + dx / layout.scale, die.p[1] + dy / layout.scale, die.p[2]];
    }
  }
}

function drawRollPortrait(ctx, die, portrait, initial, opacity, offsetX, offsetY) {
  const [x, y, z] = die.p;
  const radius = die.scale * 0.5;
  const centerX = x + die.scale * offsetX;
  const centerY = y - z * cameraLift(die) + die.scale * offsetY;
  ctx.save();
  ctx.globalAlpha = opacity;
  ctx.shadowColor = "rgba(0, 0, 0, 0.85)";
  ctx.shadowBlur = 6;
  ctx.shadowOffsetY = 4;  
  ctx.beginPath();
  ctx.arc(centerX, centerY, radius, 0, Math.PI * 2);
  ctx.fillStyle = "#1a2030";
  ctx.fill();
  ctx.save();
  ctx.clip();
  if (portrait) {
    const size = Math.min(portrait.naturalWidth, portrait.naturalHeight);
    ctx.drawImage(portrait, (portrait.naturalWidth - size) / 2, (portrait.naturalHeight - size) / 2,
      size, size, centerX - radius, centerY - radius, radius * 2, radius * 2);
  } else {
    ctx.fillStyle = "#ffeedb";
    ctx.font = `bold ${radius}px sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(initial, centerX, centerY);
  }
  ctx.restore();
  ctx.strokeStyle = KEPT_GLOW;
  ctx.lineWidth = Math.max(1, die.scale * 0.05);
  ctx.stroke();
  ctx.restore();
}

export async function previewDiceRoll(rolls, keptRoll, roller = game.user, actor = roller?.character) {
  // 3D Roll Diagnostics
  const diagnosticId = ++diceDiagnosticSequence;
  const diagnosticStart = performance.now();
  const diagnostic = (stage, details = {}) => {
    // 3D Roll Diagnostics
    console.log(`[MG 3D Roll #${diagnosticId}] ${stage}`, {
      ms: Math.round(performance.now() - diagnosticStart), ...details
    });
  };
  // 3D Roll Diagnostics
  diagnostic("01 Preview requested", {rollCount: rolls.length, visibility: document.visibilityState});
  // Expand a d100 into tens and ones while preserving whether the original result was kept.
  const pools = rolls.map(roll => (roll.dice ?? [])
    .filter(term => term.faces === 100 || Object.hasOwn(DICE_SHAPES, term.faces))
    .flatMap(term => term.results
      .filter(({ result }) => Number.isInteger(result) && result >= 1 && result <= term.faces)
      .flatMap(({ result, active }) => {
        const kept = roll === keptRoll && active;
        if (term.faces !== 100) return [{sides: term.faces, value: result, kept}];
        return [
          {sides: 10, value: Math.floor(result / 10) % 10 || 10, kept,
            faceSet: result === 100 ? "percentileAce" : "percentileTens"},
          {sides: 10, value: result % 10 || 10, kept, faceSet: "percentileOnes"}
        ];
      })))
    .filter(pool => pool.length);
  // 3D Roll Diagnostics
  diagnostic("02 Dice pools prepared", {poolSizes: pools.map(pool => pool.length)});
  if (!pools.length) return;
  const design = getDiceDesign(roller);
  const faceSets = new Set(pools.flat().map(die => String(die.faceSet ?? die.sides)));
  // 3D Roll Diagnostics
  diagnostic("03 Loading artwork", {faceSets: [...faceSets]});
  const textures = Object.fromEntries(await Promise.all(
    [...faceSets].map(async faceSet => [faceSet, await getCachedArtwork(design, faceSet)])
  ));
  // 3D Roll Diagnostics
  diagnostic("04 Artwork ready", {faceSets: Object.keys(textures)});

  const [initialLeft, initialRight] = trayEdges(window.innerWidth);
  const trayWidth = initialRight - initialLeft;
  const trayHeight = window.innerHeight;
  // 3D Roll Diagnostics
  diagnostic("05 Tray measured", {trayWidth, trayHeight, initialLeft, initialRight,
    viewportWidth: window.innerWidth, pixelRatio: window.devicePixelRatio});
  if (trayWidth < 1 || trayHeight < 1) return;
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d");
  // 3D Roll Diagnostics
  diagnostic("06 Canvas context", {available: !!ctx});
  if (!ctx) return;

  canvas.setAttribute("aria-hidden", "true");
  canvas.className = "mg-dice-preview";
  document.body.append(canvas);
  const styles = getComputedStyle(canvas);
  const offsetX = parseFloat(styles.getPropertyValue("--mg-dice-portrait-offset-x"));
  const offsetY = parseFloat(styles.getPropertyValue("--mg-dice-portrait-offset-y"));
  const portraitOffsetX = Number.isFinite(offsetX) ? offsetX : 0;
  const portraitOffsetY = Number.isFinite(offsetY) ? offsetY : -1;

  const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
  // 3D Roll Diagnostics
  diagnostic("07 Physics planning", {reducedMotion});
  const {dice, frames, marks} = planDiceRoll(pools, trayWidth, trayHeight, reducedMotion, diagnostic);
  // 3D Roll Diagnostics
  diagnostic("08 Physics ready", {frames: frames.length, diceCount: dice.length,
    durationMs: frames.length / 120 * 1000, staticFallback: frames.length === 0,
    fallbackReason: frames.length ? null : reducedMotion ? "reduced motion" : "simulation did not settle",
    firstPose: frames[0]?.[0], lastPose: frames[frames.length - 1]?.[0]});
  const started = performance.now();
  const duration = frames.length / 120 * 1000;
  const listeners = new AbortController();
  const preview = {
    footprints() {
      if (!landed || !layout) return [];
      return dice.filter(die => die.asleep && !die.held).map(die => dieFootprint(die, layout));
    },
    hitDie(event) {
      if (!layout || event.clientX < layout.left || event.clientX >= layout.right ||
        event.clientY < 0 || event.clientY >= layout.height) return;
      const x = (event.clientX - layout.origin) / layout.scale;
      const y = event.clientY / layout.scale;
      return drawOrder.findLast(body => body.hitFaces?.some(face => containsPoint(face, x, y)));
    },
    close() {
      // 3D Roll Diagnostics
      diagnostic("Roll closed", {landed, renderedFrames: diagnosticRenderedFrames});
      listeners.abort();
      canvas.remove();
      activePreviews.delete(preview);
    }
  };
  activePreviews.add(preview);
  const initial = (actor?.name || roller?.name || "?").trim().charAt(0).toUpperCase();
  const portraitPath = actor?.img || roller?.avatar;
  let portrait;
  if (portraitPath) loadImage(portraitPath).then(image => { portrait = image; });

  let expires = started + duration + (reducedMotion ? 3500 : 9000);
  let lastStep = 0;
  let drawOrder = [];
  let landed = false;
  let drag;
  let layout;
  const nudges = new Map();
  let lastPlacementCheck = -Infinity;
  // 3D Roll Diagnostics
  let diagnosticCallbacks = 0;
  let diagnosticRenderedFrames = 0;
  let diagnosticAnimatedFrames = 0;
  let diagnosticLastFrame = null;
  let diagnosticMaxGap = 0;
  let diagnosticMilestone = -1;
  let diagnosticBlocked = false;
  let diagnosticLandingDrawn = false;
  const capture = {capture: true, signal: listeners.signal};
  const consume = event => {
    event.preventDefault();
    event.stopImmediatePropagation();
  };

  // Grab and move settled dice. Releasing a fast drag applies a flick to the live physics tray.
  window.addEventListener("pointerdown", event => {
    if (!landed || reducedMotion || drag || event.button !== 0) return;
    const die = preview.hitDie(event);
    if (!die) return;
    // Later canvases paint on top, so only the frontmost die can be grabbed.
    const front = [...activePreviews].findLast(candidate => candidate.hitDie(event));
    if (front !== preview) return;
    const pointerX = (event.clientX - layout.origin) / layout.scale;
    const pointerY = event.clientY / layout.scale;
    consume(event);
    const [x, y, z] = die.p;
    const height = Math.max(z, die.scale * 1.45);
    drag = {
      die, pointer: event.pointerId,
      offsetX: x - pointerX, offsetY: y - pointerY + (height - z) * cameraLift(die),
      last: event.timeStamp, vx: 0, vy: 0
    };
    die.bounds = layout.bounds;
    nudges.delete(die);
    die.played = true;
    die.p = [x, pointerY + drag.offsetY, height];
    die.held = true;
    canvas.setPointerCapture(event.pointerId);
  }, capture);

  window.addEventListener("pointermove", event => {
    if (event.pointerId !== drag?.pointer || !layout) return;
    consume(event);
    const {die} = drag;
    const margin = die.scale * 1.7;
    const [left, right, top, bottom] = die.bounds;
    const x = Math.max(left + margin, Math.min(right - margin,
      (event.clientX - layout.origin) / layout.scale + drag.offsetX));
    const y = Math.max(top + margin, Math.min(bottom - margin,
      event.clientY / layout.scale + drag.offsetY));
    const seconds = Math.max(0.008, (event.timeStamp - drag.last) / 1000);
    drag.vx = (x - die.p[0]) / seconds;
    drag.vy = (y - die.p[1]) / seconds;
    drag.last = event.timeStamp;
    die.p = [x, y, die.p[2]];
  }, capture);

  const release = event => {
    if (event.pointerId !== drag?.pointer) return;
    consume(event);
    const {die, last, vx, vy} = drag;
    drag = undefined;
    die.held = false;
    const speed = Math.hypot(vx, vy);
    const flick = event.type === "pointerup" && event.timeStamp - last < 100 && speed > 100;
    const power = flick ? Math.min(1, 700 / speed) : 0;
    tossDie(die, vx * power, vy * power, flick ? 110 : 0);
    expires = performance.now() + 9000;
  };
  for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) {
    window.addEventListener(type, release, capture);
  }

  window.addEventListener("keydown", event => {
    if (event.key === "Escape") preview.close();
  }, {signal: listeners.signal});

  // Fit the canvas to the viewport and clip drawing to the currently visible tray.
  function frame(now) {
    if (!activePreviews.has(preview)) return;
    // 3D Roll Diagnostics
    diagnosticCallbacks++;
    if (diagnosticLastFrame !== null) diagnosticMaxGap = Math.max(diagnosticMaxGap, now - diagnosticLastFrame);
    diagnosticLastFrame = now;
    if (diagnosticCallbacks === 1) {
      // 3D Roll Diagnostics
      diagnostic("10 First animation callback", {now, started, elapsedMs: now - started,
        clockNow: performance.now(), durationMs: duration, visibility: document.visibilityState});
    }
    if (!drag && now >= expires) {
      // 3D Roll Diagnostics
      diagnostic("Playback expired", {elapsedMs: now - started, renderedFrames: diagnosticRenderedFrames});
      preview.close();
      return;
    }
    const width = window.innerWidth;
    const height = window.innerHeight;
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    const backingWidth = Math.round(width * ratio);
    const backingHeight = Math.round(height * ratio);
    if (canvas.width !== backingWidth || canvas.height !== backingHeight) {
      canvas.width = backingWidth;
      canvas.height = backingHeight;
    }
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.clearRect(0, 0, width, height);
    const [left, right] = trayEdges(width);
    if (right <= left || height <= 0) {
      // 3D Roll Diagnostics
      if (!diagnosticBlocked) diagnostic("Playback blocked: invalid tray", {left, right, height});
      diagnosticBlocked = true;
      layout = null;
      requestAnimationFrame(frame);
      return;
    }
    // 3D Roll Diagnostics
    if (diagnosticBlocked) diagnostic("Playback tray recovered", {left, right, height, elapsedMs: now - started});
    diagnosticBlocked = false;
    const scale = Math.min(1, (right - left) / trayWidth, height / trayHeight);
    const origin = left + (right - left - trayWidth * scale) / 2;
    if (layout?.left !== left || layout?.right !== right || layout?.height !== height) {
      const bounds = [(left - origin) / scale, (right - origin) / scale, 0, height / scale];
      layout = {left, right, height, origin, scale, bounds};
      for (const die of dice) {
        if (!die.played) continue;
        die.bounds = bounds;
        const margin = die.scale * 1.7;
        const [x, y, z] = die.p;
        const [minX, maxX, minY, maxY] = bounds;
        die.p = [Math.max(minX + margin, Math.min(maxX - margin, x)),
          Math.max(minY + margin, Math.min(maxY - margin, y)), z];
      }
    }
    ctx.save();
    ctx.beginPath();
    ctx.rect(left, 0, right - left, height);
    ctx.clip();
    ctx.translate(origin, 0);
    ctx.scale(scale, scale);

    // Play back the simulated poses, then resume live physics for flicked dice.
    const elapsed = Math.max(0, now - started);
    const tick = elapsed * 0.12;
    if (!landed && frames.length) {
      const index = Math.min(frames.length - 1, Math.floor(tick));
      frames[index].forEach((pose, i) => Object.assign(dice[i], pose));
    }
    if (elapsed >= duration && !landed) {
      // 3D Roll Diagnostics
      diagnostic("12 Landing reached", {elapsedMs: elapsed, durationMs: duration,
        callbacks: diagnosticCallbacks, animatedFrames: diagnosticAnimatedFrames,
        maxFrameGapMs: diagnosticMaxGap, plannedFrames: frames.length});
      landed = true;
      lastStep = Math.floor(tick);
      for (const die of dice) {
        die.asleep = true;
        die.v = die.w = [0, 0, 0];
      }
    }
    if (landed && !reducedMotion) {
      const target = Math.floor(tick);
      lastStep = Math.max(lastStep, target - 12);
      while (lastStep < target) {
        if (dice.some(die => !die.asleep)) stepDice(dice);
        lastStep++;
      }
    }
    if (landed) {
      // Slide settled dice without rotating their faces or changing the roll result.
      for (const [die, {from, to, start}] of nudges) {
        if (!die.asleep || die.held) {
          nudges.delete(die);
          continue;
        }
        const progress = Math.min(1, (now - start) / 150);
        const ease = 1 - (1 - progress) ** 2;
        die.p = from.map((value, i) => value + (to[i] - value) * ease);
        if (progress === 1) nudges.delete(die);
      }
      if (now - lastPlacementCheck >= 150) {
        lastPlacementCheck = now;
        const olderDice = [];
        for (const other of activePreviews) {
          if (other === preview) break;
          olderDice.push(...other.footprints());
        }
        if (olderDice.length) {
          for (const die of dice) {
            if (!die.asleep || die.held || nudges.has(die)) continue;
            const to = findClearDicePosition(die, layout, olderDice, dice);
            if (!to) continue;
            if (reducedMotion) die.p = to;
            else {
              nudges.set(die, {from: die.p, to, start: now});
              // Reserve the destination for other dice choosing a spot in this frame.
              olderDice.push(dieFootprint({...die, p: to}, layout));
            }
          }
        }
      }
    }
    // Fade in kept-result feedback after landing and draw ground shadows underneath the dice.
    const reveal = Math.min(1, Math.max(0, (elapsed - duration) / 180));
    const phase = reducedMotion ? 0 : (Math.max(0, elapsed - duration) % KEPT_BORDER_PERIOD) / KEPT_BORDER_PERIOD;
    const fade = drag ? 1 : Math.min(1, (expires - now) / 240);
    for (const die of dice) drawGroundShadow(ctx, die, fade, ratio * scale);
    drawOrder = [...dice].sort((a, b) => Number(!!a.held) - Number(!!b.held) || a.p[1] - b.p[1]);
    for (const die of drawOrder) {
      ctx.globalAlpha = fade * (die.kept ? 1 : 1 - 0.55 * reveal);
      drawDie(ctx, textures[die.faceSet ?? die.sides], die, marks[dice.indexOf(die)], reveal, phase, ratio * scale);
    }
    if (reveal > 0) {
      for (const die of drawOrder) {
        if (die.kept) drawRollPortrait(ctx, die, portrait, initial, fade * reveal, portraitOffsetX, portraitOffsetY);
      }
    }
    ctx.restore();
    // 3D Roll Diagnostics
    diagnosticRenderedFrames++;
    if (!landed) diagnosticAnimatedFrames++;
    const diagnosticProgress = duration ? Math.min(4, Math.floor(elapsed / duration * 4)) : 4;
  if (diagnosticProgress > diagnosticMilestone || (landed && !diagnosticLandingDrawn)) {
      diagnosticMilestone = diagnosticProgress;
      diagnosticLandingDrawn = landed;
      // 3D Roll Diagnostics
      diagnostic(landed ? "13 Landed dice drawn" : "11 Animation frame drawn", {
        elapsedMs: elapsed, durationMs: duration, frameIndex: frames.length ? Math.min(frames.length - 1, Math.floor(tick)) : null,
        renderedFrames: diagnosticRenderedFrames, maxFrameGapMs: diagnosticMaxGap, visibility: document.visibilityState,
        tray: {left, right, height, scale}, canvas: {width: canvas.width, height: canvas.height},
        firstDie: dice[0] ? {position: [...dice[0].p], rotation: [...dice[0].q], visibleFaces: dice[0].hitFaces?.length ?? 0} : null
      });
    }
    requestAnimationFrame(frame);
  }
  // 3D Roll Diagnostics
  diagnostic("09 Playback scheduled", {durationMs: duration, started});
  requestAnimationFrame(frame);
}

// Every connected client can animate a newly created roll it is allowed to see.
/* Shared Chat Roll Hook
==============================================================================================================================================*/
// Play a new visible roll on each client using its author’s appearance and the saved kept-pool index.
Hooks.on("createChatMessage", message => {
  // 3D Roll Diagnostics
  if (message.isContentVisible && message.rolls?.length) console.log("[MG 3D Roll] Chat roll received", {
    rollCount: message.rolls.length, diceSoNice: !!game.dice3d
  });
  if (!message.isContentVisible || game.dice3d) return;
  const rolls = message.rolls;
  if (!rolls?.length) return;
  const keptIndex = message.getFlag("midnight-gambit", "keptRollIndex");
  const rollerId = message.user?.id ?? message.user;
  const roller = game.users.get(rollerId) ?? null;
  const actor = ChatMessage.getSpeakerActor(message.speaker) ?? roller?.character;
  previewDiceRoll(rolls, rolls[keptIndex] ?? rolls[0], roller, actor)
    .catch(error => console.warn("Midnight Gambit dice preview failed", error));
});
