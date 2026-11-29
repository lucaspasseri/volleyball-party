import { beachArt } from "./beach-art";
import type { Point } from "./beach";
import { isCharacter, template, type SceneStickerId } from "./characters";
import type { StickerId } from "./stickers";

// Each row describes a transverse line on the published 1536 × 1024 painting.
// Interpolate its height at x before interpolating between rows at y.
const depthLines = [
  { left: 100, right: 100, adultWidth: 0.021 }, // horizon
  { left: 305, right: 195, adultWidth: 0.065 }, // distant beachgoers
  { left: 515, right: 442, adultWidth: 0.094 }, // net posts
  { left: 646, right: 561, adultWidth: 0.121 }, // near court edges
  { left: 905, right: 1011, adultWidth: 0.201 }, // mosaic
  { left: 1080, right: 1186, adultWidth: 0.23 },
];
export const perspectiveLimits = { min: 0.03, max: 0.212 };
export function beachDepth({ x, y }: Point) {
  const height = (row: (typeof depthLines)[number]) =>
    (row.left + (row.right - row.left) * x) / beachArt.height;
  for (let i = 1; i < depthLines.length; i++) {
    const far = height(depthLines[i - 1]);
    const near = height(depthLines[i]);
    if (y <= near) return i - 1 + Math.max(0, (y - far) / (near - far));
  }
  return depthLines.length - 1;
}
export function depthOrder(point: Point) {
  return 1 + Math.round(beachDepth(point) * 1000);
}
export function adultWidth(depth: number, limits = perspectiveLimits) {
  const bounded = Math.max(0, Math.min(depthLines.length - 1, depth));
  const i = Math.min(Math.floor(bounded), depthLines.length - 2);
  const far = depthLines[i].adultWidth;
  const near = depthLines[i + 1].adultWidth;
  return Math.max(
    limits.min,
    Math.min(limits.max, far + (near - far) * (bounded - i)),
  );
}

const poses = {
  standing: { width: 1, elevation: 0, shadow: [0.5, 0.08, 0.33] },
  running: { width: 0.96, elevation: 0, shadow: [0.43, 0.07, 0.28] },
  jumping: { width: 0.94, elevation: 0.16, shadow: [0.35, 0.075, 0.18] },
  diving: { width: 1.03, elevation: 0.1, shadow: [0.58, 0.08, 0.18] },
  seated: { width: 0.62, elevation: 0, shadow: [0.72, 0.12, 0.27] },
  chair: { width: 0.73, elevation: 0, shadow: [0.73, 0.11, 0.27] },
  lying: { width: 1.06, elevation: 0, shadow: [0.76, 0.12, 0.2] },
  swimming: { width: 0.78, elevation: 0, shadow: [0, 0, 0] },
  gliding: { width: 0.75, elevation: 0, shadow: [0, 0, 0] },
} as const;
type Pose = keyof typeof poses;
type Profile = {
  pose: Pose;
  x: number;
  y: number;
  size?: number;
  paintedShadow?: boolean;
  speaker?: Point;
};
function at(
  pose: Pose,
  x: number,
  y: number,
  size?: number,
  paintedShadow?: boolean,
): Profile {
  return { pose, x, y, size, paintedShadow };
}
// New compositions measure the ground and speaker directly on the 256 px art.
function withSpeaker(
  pose: Pose,
  [groundX, groundY]: [number, number],
  [headX, headY]: [number, number],
  size?: number,
): Profile {
  return {
    pose,
    x: groundX / 256,
    y: groundY / 256,
    size,
    speaker: { x: headX / 256, y: headY / 256 },
  };
}

// Coordinates are measured within the transparent export, including props.
// Size is relative to a standing adult at the same ground point.
const profiles: Partial<Record<StickerId, Profile>> = {
  levantadora: at("standing", 0.5, 0.95, 1.16),
  foguete: at("running", 0.46, 0.94),
  paredao: at("standing", 0.51, 0.94, 1.04),
  siri: at("standing", 0.5, 0.89, 0.26),
  capita: at("standing", 0.47, 0.94),
  mergulho: at("diving", 0.49, 0.73),
  saque: at("standing", 0.48, 0.94, 1.12),
  cortada: at("jumping", 0.39, 0.94, 1.03),
  manchete: at("standing", 0.5, 0.87, 0.84),
  largadinha: at("jumping", 0.43, 0.94),
  bloqueio: at("jumping", 0.4, 0.95, 1.04),
  "salva-vidas": at("standing", 0.51, 0.94),
  surfista: at("standing", 0.45, 0.95),
  gaivota: at("standing", 0.51, 0.93, 0.32),
  tchibum: at("gliding", 0.91, 0.85, 0.96),
  crawl: at("swimming", 0.5, 0.67),
  embaixadinha: at("standing", 0.43, 0.92),
  calcadao: at("running", 0.49, 0.92),
  soneca: at("chair", 0.51, 0.88),
  capivara: at("seated", 0.5, 0.92, 0.46),
  protetor: at("standing", 0.51, 0.94),
  milho: at("seated", 0.51, 0.9),
  cadeirinha: at("chair", 0.49, 0.93),
  leque: at("seated", 0.54, 0.79, 0.73),
  ponto: at("seated", 0.51, 0.9, 0.68),
  coco: at("running", 0.38, 0.94, 0.27),
  brinde: at("standing", 0.48, 0.94),
  selfie: at("standing", 0.49, 0.94),
  passinho: at("running", 0.33, 0.94),
  cooler: at("chair", 0.5, 0.91, 0.77),
  "golpe-da-mare": at("jumping", 0.54, 0.94),
  "maga-do-mormaco": at("standing", 0.48, 0.95, 1.07),
  "ronin-do-milho": at("seated", 0.46, 0.9, 0.75),
  "capita-do-coco": at("standing", 0.48, 0.94),
  "mecha-bloqueio": at("standing", 0.51, 0.94, 0.92),
  "axolote-surfista": at("gliding", 0.51, 0.84, 0.49),
  "goleira-lunar": at("diving", 0.51, 0.89),
  "rei-da-bicicleta": at("diving", 0.5, 0.92),
  "enterrada-solar": at("jumping", 0.38, 0.94, 1.04),
  "saque-de-raquete": at("standing", 0.48, 0.94, 1.1),
  "rodas-na-orla": at("running", 0.47, 0.92),
  "campea-sobre-rodas": at("chair", 0.48, 0.93, 0.88),
  "nadador-torpedo": at("gliding", 0.4, 0.77, 1.0),
  "guitarra-de-concha": at("standing", 0.49, 0.94),
  "diva-do-vento": at("standing", 0.49, 0.94),
  "dj-do-isopor": at("chair", 0.5, 0.91, 0.77),
  "baixo-da-onda": at("chair", 0.48, 0.93),
  "sanfona-de-sol": at("standing", 0.5, 0.94),
  "rap-do-picole": at("standing", 0.5, 0.93),
  "rainha-do-tambor": at("standing", 0.5, 0.94),
  "astronauta-de-boia": at("swimming", 0.48, 0.6, 0.78),
  "detetive-de-canga": at("chair", 0.46, 0.92),
  "chef-do-arcade": at("jumping", 0.42, 0.94),
  "vampira-do-sol": at("running", 0.46, 0.93),
  "monstro-da-selfie": at("standing", 0.5, 0.94, 1.05),
  "cavaleira-do-fliper": at("seated", 0.37, 0.9, 0.73),
  hinata: at("jumping", 0.45, 0.93),
  kageyama: at("running", 0.29, 0.94),
  daichi: at("standing", 0.51, 0.93, 0.86),
  nishinoya: at("diving", 0.52, 0.82, 1.02, true),
  tanaka: at("standing", 0.49, 0.92, 0.87, true),
  tsukishima: at("jumping", 0.48, 0.91),
  goku: at("jumping", 0.52, 0.91),
  gohan: at("jumping", 0.47, 0.94),
  piccolo: at("seated", 0.49, 0.9),
  vegeta: at("standing", 0.51, 0.94, 0.91),
  krillin: at("standing", 0.5, 0.91, 0.71, true),
  roshi: at("chair", 0.51, 0.91),
  giba: at("jumping", 0.48, 0.93),
  serginho: at("diving", 0.49, 0.94),
  marcelinho: at("standing", 0.49, 0.94),
  ricardo: at("jumping", 0.5, 0.94, 1.1),
  emanuel: at("standing", 0.51, 0.94, 0.84),
  alison: at("standing", 0.5, 0.94, 1.07),
  sonic: at("running", 0.47, 0.9, 0.52, true),
  tails: at("running", 0.49, 0.91, 0.49, true),
  ryu: at("standing", 0.52, 0.94),
  chunli: at("standing", 0.5, 0.91, 0.89, true),
  "mae-com-bebe": withSpeaker("standing", [114, 243], [128, 26], 0.94),
  "pai-e-filha": withSpeaker("running", [110, 242], [101, 15], 1.06),
  "colo-de-gato": withSpeaker("standing", [122, 242], [123, 14], 0.99),
  "passeio-com-cachorro": withSpeaker("running", [70, 230], [77, 29], 1.04),
  "canga-florida": withSpeaker("standing", [127, 243], [123, 15], 0.96),
  "canga-vestido-e-coco": withSpeaker("standing", [122, 243], [123, 15], 1.05),
  "canga-na-caminhada": withSpeaker("running", [122, 243], [120, 15], 0.93),
  "canga-geometrica-na-cadeira": withSpeaker("chair", [137, 239], [128, 16], 0.69),
  "danca-de-canga": withSpeaker("running", [63, 242], [99, 32], 0.9),
  "canga-ao-vento": withSpeaker("standing", [46, 209], [50, 48], 1.26),
  "leitura-na-toalha": withSpeaker("lying", [124, 171], [69, 85], 1.15),
  "oculos-na-espreguicadeira": withSpeaker("chair", [91, 206], [61, 45], 1.02),
  "risada-na-praia": withSpeaker("standing", [136, 240], [124, 19], 0.98),
  "conversa-animada": withSpeaker("standing", [142, 243], [123, 16], 0.96),
  "violao-na-areia": withSpeaker("seated", [108, 232], [112, 24], 0.64),
  "foto-na-praia": withSpeaker("standing", [126, 238], [117, 15], 0.93),
  "cochilo-na-toalha": withSpeaker("lying", [129, 172], [205, 84], 1.08),
  "defesa-em-mergulho": withSpeaker("diving", [131, 159], [81, 98], 1.18),
  "pronto-para-receber": withSpeaker("standing", [128, 240], [149, 22], 0.76),
  "chute-de-futevolei": withSpeaker("standing", [108, 243], [106, 48], 1.11),
  "yoga-da-arvore": withSpeaker("standing", [114, 243], [115, 15], 0.99),
  "pulo-de-alegria": withSpeaker("jumping", [123, 231], [119, 36], 0.92),
  "alongamento-na-areia": withSpeaker("seated", [82, 185], [138, 56], 0.9),
  "ponto-de-joelhos": withSpeaker("seated", [137, 241], [117, 17], 0.68),
  "grandao-do-cooler": withSpeaker("running", [130, 240], [131, 18], 1.1),
  "aceno-prateado": withSpeaker("standing", [120, 242], [119, 15], 0.91),
  "brinde-sobre-rodas": withSpeaker("chair", [129, 239], [104, 15], 0.79),
  "afro-e-volei": withSpeaker("standing", [120, 243], [124, 15], 1.03),
  "protetor-no-ombro": withSpeaker("standing", [130, 242], [125, 16], 1.09),
  "bolsa-de-praia": withSpeaker("running", [118, 239], [121, 15], 0.83),
};

const defaultProfile = at("standing", 0.5, 0.95);
export function stickerProfile(id: SceneStickerId) {
  const body = isCharacter(id) ? template(id) : null;
  const reference = isCharacter(id) ? template(id).reference : id;
  const { pose, x, y, size, paintedShadow, speaker } =
    profiles[reference] ?? defaultProfile;
  const { width, elevation, shadow } = poses[pose];
  return {
    pose,
    anchor: { x: body?.ground.x ?? x, y: (body?.ground.y ?? y) + elevation },
    speaker,
    size: size ?? width,
    shadowWidth: shadow[0],
    shadowHeight: shadow[1],
    shadowOpacity: paintedShadow ? 0 : shadow[2],
  };
}

// The canopy shades a trapezoid. Feather the boundary over roughly half a step.
export function canopyShade({ x, y }: Point) {
  const px = x * beachArt.width,
    py = y * beachArt.height;
  const back = 345 + (px - 1100) * 0.045;
  const front = 410 + (px - 1100) * 0.085;
  const inside = Math.min(px - 1100, 1474 - px, py - back, front - py);
  return Math.max(0, Math.min(1, (inside + 8) / 16));
}
export function stickerWidth(point: Point, id: SceneStickerId) {
  return adultWidth(beachDepth(point)) * stickerProfile(id).size;
}
