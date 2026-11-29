import type { ZoneId } from "./beach";

import {
  tributes,
  tributeCollections,
  tributeIds,
} from "./tribute-stickers";

const collections = {
  beach: {
    name: "Turma da praia",
    categories: ["volei", "praia-mar", "sossego", "festa"],
    showAll: false,
  },
  "pop-culture": {
    name: "Cultura pop",
    categories: ["anime", "sports", "music", "movies-games"],
    showAll: true,
  },
  "gente-da-praia": {
    name: "Gente da praia",
    categories: ["familia-e-pets", "cangas", "descanso-e-conversa", "esporte-e-movimento", "jeitos-da-praia"],
    showAll: false,
  },
} as const;

type CollectionId = keyof typeof collections;
type TributeCollectionId = keyof typeof tributeCollections;
type StickerCollectionId = CollectionId | TributeCollectionId;
type CategoryId = (typeof collections)[CollectionId]["categories"][number];

const categoryNames: Record<CategoryId, string> = {
  volei: "Vôlei",
  "praia-mar": "Praia e mar",
  sossego: "Sossego",
  festa: "Festa",
  anime: "Anime",
  sports: "Esportes",
  music: "Música",
  "movies-games": "Cinema e games",
  "familia-e-pets": "Família e pets",
  cangas: "Cangas",
  "descanso-e-conversa": "Descanso e conversa",
  "esporte-e-movimento": "Esporte e movimento",
  "jeitos-da-praia": "Jeitos da praia",
};

type Sticker = { name: string; category: CategoryId; zone: ZoneId };

const originals = {
  levantadora: { name: "Levantadora", category: "volei", zone: "quadras" },
  foguete: { name: "Foguete da areia", category: "volei", zone: "quadras" },
  paredao: { name: "Paredão", category: "volei", zone: "quadras" },
  siri: { name: "Siri do saque", category: "volei", zone: "quadras" },
  capita: { name: "Capitã da quadra", category: "volei", zone: "quadras" },
  mergulho: { name: "Peixinho", category: "volei", zone: "quadras" },
  saque: { name: "Saque viagem", category: "volei", zone: "quadras" },
  cortada: { name: "Cortada no alto", category: "volei", zone: "quadras" },
  manchete: { name: "Dona da manchete", category: "volei", zone: "quadras" },
  largadinha: {
    name: "Largadinha de leve",
    category: "volei",
    zone: "quadras",
  },
  bloqueio: { name: "Muralha no ar", category: "volei", zone: "quadras" },
  "salva-vidas": {
    name: "Salva-vidas",
    category: "praia-mar",
    zone: "quadras",
  },
  surfista: { name: "Surfista", category: "praia-mar", zone: "beira-mar" },
  gaivota: { name: "Gaivota da orla", category: "praia-mar", zone: "quadras" },
  tchibum: { name: "Tchibum!", category: "praia-mar", zone: "mar" },
  crawl: { name: "De braçada", category: "praia-mar", zone: "mar" },
  embaixadinha: {
    name: "Embaixadinha",
    category: "praia-mar",
    zone: "beira-mar",
  },
  calcadao: {
    name: "Passada no calçadão",
    category: "praia-mar",
    zone: "calcadao",
  },
  soneca: { name: "Mestre da soneca", category: "sossego", zone: "cadeiras" },
  capivara: { name: "Capivara do sol", category: "sossego", zone: "quadras" },
  protetor: {
    name: "Passa o protetor",
    category: "sossego",
    zone: "beira-mar",
  },
  milho: { name: "Milho da praia", category: "sossego", zone: "torcida" },
  cadeirinha: {
    name: "Só mais um capítulo",
    category: "sossego",
    zone: "beira-mar",
  },
  leque: { name: "Brisa de leque", category: "sossego", zone: "gazebo" },
  ponto: { name: "É ponto!", category: "festa", zone: "quadras" },
  coco: { name: "Coco gelado", category: "festa", zone: "quadras" },
  brinde: { name: "Um brinde!", category: "festa", zone: "coolers" },
  selfie: { name: "Selfie da orla", category: "festa", zone: "calcadao" },
  passinho: { name: "No passinho", category: "festa", zone: "gazebo" },
  cooler: { name: "Chegou o gelo", category: "festa", zone: "coolers" },
  "golpe-da-mare": {
    name: "Golpe da maré",
    category: "anime",
    zone: "quadras",
  },
  "maga-do-mormaco": {
    name: "Maga do mormaço",
    category: "anime",
    zone: "beira-mar",
  },
  "ronin-do-milho": {
    name: "Ronin do milho",
    category: "anime",
    zone: "torcida",
  },
  "capita-do-coco": {
    name: "Capitã do coco",
    category: "anime",
    zone: "coolers",
  },
  "mecha-bloqueio": {
    name: "Mecha do bloqueio",
    category: "anime",
    zone: "quadras",
  },
  "axolote-surfista": {
    name: "Axolote surfista",
    category: "anime",
    zone: "mar",
  },
  "goleira-lunar": {
    name: "Goleira lunar",
    category: "sports",
    zone: "quadras",
  },
  "rei-da-bicicleta": {
    name: "Rei da bicicleta",
    category: "sports",
    zone: "beira-mar",
  },
  "enterrada-solar": {
    name: "Enterrada solar",
    category: "sports",
    zone: "quadras",
  },
  "saque-de-raquete": {
    name: "Saque de raquete",
    category: "sports",
    zone: "beira-mar",
  },
  "rodas-na-orla": {
    name: "Rodas na orla",
    category: "sports",
    zone: "calcadao",
  },
  "campea-sobre-rodas": {
    name: "Campeã sobre rodas",
    category: "sports",
    zone: "torcida",
  },
  "nadador-torpedo": {
    name: "Nadador torpedo",
    category: "sports",
    zone: "mar",
  },
  "guitarra-de-concha": {
    name: "Guitarra de concha",
    category: "music",
    zone: "gazebo",
  },
  "diva-do-vento": { name: "Diva do vento", category: "music", zone: "gazebo" },
  "dj-do-isopor": { name: "DJ do isopor", category: "music", zone: "coolers" },
  "baixo-da-onda": {
    name: "Baixo da onda",
    category: "music",
    zone: "cadeiras",
  },
  "sanfona-de-sol": {
    name: "Sanfona de sol",
    category: "music",
    zone: "gazebo",
  },
  "rap-do-picole": {
    name: "Rap do picolé",
    category: "music",
    zone: "calcadao",
  },
  "rainha-do-tambor": {
    name: "Rainha do tambor",
    category: "music",
    zone: "torcida",
  },
  "astronauta-de-boia": {
    name: "Astronauta de boia",
    category: "movies-games",
    zone: "mar",
  },
  "detetive-de-canga": {
    name: "Detetive de canga",
    category: "movies-games",
    zone: "cadeiras",
  },
  "chef-do-arcade": {
    name: "Chef do arcade",
    category: "movies-games",
    zone: "quadras",
  },
  "vampira-do-sol": {
    name: "Vampira do sol",
    category: "movies-games",
    zone: "calcadao",
  },
  "monstro-da-selfie": {
    name: "Monstro da selfie",
    category: "movies-games",
    zone: "calcadao",
  },
  "cavaleira-do-fliper": {
    name: "Cavaleira do flíper",
    category: "movies-games",
    zone: "beira-mar",
  },
} as const satisfies Record<string, Sticker>;

const beachGuests = {
  "mae-com-bebe": { name: "Mãe com bebê no colo", category: "familia-e-pets", zone: "gazebo" },
  "pai-e-filha": { name: "Pai e filha de mãos dadas", category: "familia-e-pets", zone: "calcadao" },
  "colo-de-gato": { name: "Gato no colo", category: "familia-e-pets", zone: "gazebo" },
  "passeio-com-cachorro": { name: "Passeio com o cachorro", category: "familia-e-pets", zone: "calcadao" },
  "canga-florida": { name: "Canga florida", category: "cangas", zone: "beira-mar" },
  "canga-vestido-e-coco": { name: "Canga-vestido e água de coco", category: "cangas", zone: "coolers" },
  "canga-na-caminhada": { name: "Caminhada descalça de canga", category: "cangas", zone: "beira-mar" },
  "canga-geometrica-na-cadeira": { name: "Canga geométrica na cadeira", category: "cangas", zone: "cadeiras" },
  "danca-de-canga": { name: "Dança de canga", category: "cangas", zone: "gazebo" },
  "canga-ao-vento": { name: "Canga aberta ao vento", category: "cangas", zone: "beira-mar" },
  "leitura-na-toalha": { name: "Leitura na toalha", category: "descanso-e-conversa", zone: "beira-mar" },
  "oculos-na-espreguicadeira": { name: "Óculos escuros na espreguiçadeira", category: "descanso-e-conversa", zone: "cadeiras" },
  "risada-na-praia": { name: "Gargalhada na praia", category: "descanso-e-conversa", zone: "gazebo" },
  "conversa-animada": { name: "Conversa de mãos abertas", category: "descanso-e-conversa", zone: "gazebo" },
  "violao-na-areia": { name: "Violão na areia", category: "descanso-e-conversa", zone: "beira-mar" },
  "foto-na-praia": { name: "Foto da praia pelo celular", category: "descanso-e-conversa", zone: "calcadao" },
  "cochilo-na-toalha": { name: "Cochilo na toalha", category: "descanso-e-conversa", zone: "beira-mar" },
  "defesa-em-mergulho": { name: "Defesa de peixinho", category: "esporte-e-movimento", zone: "quadras" },
  "pronto-para-receber": { name: "Agachado para a defesa", category: "esporte-e-movimento", zone: "quadras" },
  "chute-de-futevolei": { name: "Chute alto de futevôlei", category: "esporte-e-movimento", zone: "beira-mar" },
  "yoga-da-arvore": { name: "Yoga na postura da árvore", category: "esporte-e-movimento", zone: "beira-mar" },
  "pulo-de-alegria": { name: "Pulo de alegria", category: "esporte-e-movimento", zone: "beira-mar" },
  "alongamento-na-areia": { name: "Alongamento na areia", category: "esporte-e-movimento", zone: "beira-mar" },
  "ponto-de-joelhos": { name: "Comemoração de joelhos", category: "esporte-e-movimento", zone: "quadras" },
  "grandao-do-cooler": { name: "Barbudo levando o cooler", category: "jeitos-da-praia", zone: "coolers" },
  "aceno-prateado": { name: "Sorriso e aceno de cabelos prateados", category: "jeitos-da-praia", zone: "calcadao" },
  "brinde-sobre-rodas": { name: "Bebida gelada sobre rodas", category: "jeitos-da-praia", zone: "calcadao" },
  "afro-e-volei": { name: "Atleta de cabelo afro com bola", category: "jeitos-da-praia", zone: "quadras" },
  "protetor-no-ombro": { name: "Protetor solar no ombro", category: "jeitos-da-praia", zone: "beira-mar" },
  "bolsa-de-praia": { name: "Óculos e bolsa de praia", category: "jeitos-da-praia", zone: "cadeiras" },
} as const satisfies Record<string, Sticker>;

export const stickers = { ...originals, ...tributes, ...beachGuests };
export type StickerId = keyof typeof stickers;
export const stickerIds = Object.keys(stickers) as StickerId[];

type StickerGroup = { name: string; ids: StickerId[] };
type StickerCollection = StickerGroup & {
  id: StickerCollectionId;
  groups: StickerGroup[];
  showAll: boolean;
};

const originalCollections: StickerCollection[] = (
  Object.keys(collections) as CollectionId[]
).map((id) => {
  const { name, categories, showAll } = collections[id];
  const groups = categories.map((category) => ({
    name: categoryNames[category],
    ids: stickerIds.filter(
      (sticker) => stickers[sticker].category === category,
    ),
  }));
  const ids = groups.flatMap((group) => group.ids);
  return { id, name, groups, ids, showAll };
});

export const stickerCollections: StickerCollection[] = [
  ...originalCollections,
  ...(Object.keys(tributeCollections) as TributeCollectionId[]).map(id => ({
    id,
    name: tributeCollections[id],
    ids: tributeIds.filter((sticker) => tributes[sticker].category === id),
    groups: [],
    showAll: false,
  })),
];

export function stickerSrc(id: StickerId) {
  return `/beach/stickers/${id}.webp`;
}
