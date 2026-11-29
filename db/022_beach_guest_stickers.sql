-- Register Gente da praia for placements and invitation analytics.
alter table pesca.sticker_placements
  drop constraint sticker_placements_sticker_id_check,
  add constraint sticker_placements_sticker_id_check check (photo_id is not null or sticker_id in (
    'levantadora', 'foguete', 'paredao', 'siri',
    'capita', 'mergulho', 'saque', 'cortada',
    'manchete', 'largadinha', 'bloqueio', 'salva-vidas',
    'surfista', 'gaivota', 'tchibum', 'crawl',
    'embaixadinha', 'calcadao', 'soneca', 'capivara',
    'protetor', 'milho', 'cadeirinha', 'leque',
    'ponto', 'coco', 'brinde', 'selfie',
    'passinho', 'cooler', 'golpe-da-mare', 'maga-do-mormaco',
    'ronin-do-milho', 'capita-do-coco', 'mecha-bloqueio', 'axolote-surfista',
    'goleira-lunar', 'rei-da-bicicleta', 'enterrada-solar', 'saque-de-raquete',
    'rodas-na-orla', 'campea-sobre-rodas', 'nadador-torpedo', 'guitarra-de-concha',
    'diva-do-vento', 'dj-do-isopor', 'baixo-da-onda', 'sanfona-de-sol',
    'rap-do-picole', 'rainha-do-tambor', 'astronauta-de-boia', 'detetive-de-canga',
    'chef-do-arcade', 'vampira-do-sol', 'monstro-da-selfie', 'cavaleira-do-fliper',
    'hinata', 'kageyama', 'nishinoya', 'tsukishima', 'tanaka',
    'daichi', 'goku', 'vegeta', 'piccolo', 'krillin',
    'roshi', 'gohan', 'giba', 'marcelinho', 'serginho',
    'emanuel', 'ricardo', 'alison', 'sonic', 'tails',
    'ryu', 'chunli',
    'mae-com-bebe', 'pai-e-filha', 'colo-de-gato', 'passeio-com-cachorro',
    'canga-florida', 'canga-vestido-e-coco', 'canga-na-caminhada', 'canga-geometrica-na-cadeira',
    'danca-de-canga', 'canga-ao-vento', 'leitura-na-toalha', 'oculos-na-espreguicadeira',
    'risada-na-praia', 'conversa-animada', 'violao-na-areia', 'foto-na-praia',
    'cochilo-na-toalha', 'defesa-em-mergulho', 'pronto-para-receber', 'chute-de-futevolei',
    'yoga-da-arvore', 'pulo-de-alegria', 'alongamento-na-areia', 'ponto-de-joelhos',
    'grandao-do-cooler', 'aceno-prateado', 'brinde-sobre-rodas', 'afro-e-volei',
    'protetor-no-ombro', 'bolsa-de-praia'
  ));

create or replace function pesca.analytics_sticker_collection(sticker text) returns text
language sql immutable strict set search_path = '' as $$
  select case
    when sticker in ('levantadora','foguete','paredao','siri','capita','mergulho','saque','cortada','manchete','largadinha',
      'bloqueio','salva-vidas','surfista','gaivota','tchibum','crawl','embaixadinha','calcadao','soneca','capivara',
      'protetor','milho','cadeirinha','leque','ponto','coco','brinde','selfie','passinho','cooler') then 'beach'
    when sticker in ('golpe-da-mare','maga-do-mormaco','ronin-do-milho','capita-do-coco','mecha-bloqueio',
      'axolote-surfista','goleira-lunar','rei-da-bicicleta','enterrada-solar','saque-de-raquete','rodas-na-orla',
      'campea-sobre-rodas','nadador-torpedo','guitarra-de-concha','diva-do-vento','dj-do-isopor','baixo-da-onda',
      'sanfona-de-sol','rap-do-picole','rainha-do-tambor','astronauta-de-boia','detetive-de-canga','chef-do-arcade',
      'vampira-do-sol','monstro-da-selfie','cavaleira-do-fliper') then 'pop-culture'
    when sticker in ('hinata','kageyama','nishinoya','tsukishima','tanaka','daichi') then 'haikyu'
    when sticker in ('goku','vegeta','piccolo','krillin','roshi','gohan') then 'dragon-ball-z'
    when sticker in ('giba','marcelinho','serginho') then 'lendas-quadra'
    when sticker in ('emanuel','ricardo','alison') then 'lendas-praia'
    when sticker in ('sonic','tails','ryu','chunli') then 'games'
    when sticker in (
      'mae-com-bebe', 'pai-e-filha', 'colo-de-gato', 'passeio-com-cachorro',
      'canga-florida', 'canga-vestido-e-coco', 'canga-na-caminhada', 'canga-geometrica-na-cadeira',
      'danca-de-canga', 'canga-ao-vento', 'leitura-na-toalha', 'oculos-na-espreguicadeira',
      'risada-na-praia', 'conversa-animada', 'violao-na-areia', 'foto-na-praia',
      'cochilo-na-toalha', 'defesa-em-mergulho', 'pronto-para-receber', 'chute-de-futevolei',
      'yoga-da-arvore', 'pulo-de-alegria', 'alongamento-na-areia', 'ponto-de-joelhos',
      'grandao-do-cooler', 'aceno-prateado', 'brinde-sobre-rodas', 'afro-e-volei',
      'protetor-no-ombro', 'bolsa-de-praia'
    ) then 'gente-da-praia'
    when sticker = 'personalized' then 'personalized'
  end;
$$;
