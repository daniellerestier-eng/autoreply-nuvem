// Central de jogos: quizzes (locais, com imagem/audio e por IA), jogos de turno (termo, velha, blackjack,
// codigo, numero, digitacao, bingo) e economia de moedas por conversa. As respostas podem ser digitadas
// direto no chat (sem barra) enquanto uma rodada esta aberta.
import sharp from 'sharp'
import { E, json, buf, pick, shuffle, esc, FONT, norm, voice } from './cmdkit.js'

const jsonOf = t => { const m = String(t || '').match(/\{[\s\S]*\}/); if (!m) throw new Error('sem JSON'); return JSON.parse(m[0]) }
const clean = s => norm(s).replace(/\([^)]*\)|\[[^\]]*\]/g, '').replace(/\b(feat|ft)\b.*$/, '').replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim()
const lev = (a, b) => { if (a === b) return 0; const m = a.length, n = b.length, d = Array.from({ length: n + 1 }, (_, j) => j); for (let i = 1; i <= m; i++) { let p = d[0]; d[0] = i; for (let j = 1; j <= n; j++) { const t = d[j]; d[j] = Math.min(d[j] + 1, d[j - 1] + 1, p + (a[i - 1] === b[j - 1] ? 0 : 1)); p = t } } return d[n] }
const near = (g, a) => { g = clean(g); a = clean(a); if (!g || !a) return false; if (g === a) return true; const tol = a.length >= 10 ? 2 : a.length >= 5 ? 1 : 0; return lev(g, a) <= tol }
const L = 'ABCD'
const today = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' })
const NL = '\n'

// ------------------------------------------------------------------ bancos de perguntas
const CAPITAIS = [['Argentina', 'Buenos Aires'], ['Chile', 'Santiago'], ['Peru', 'Lima'], ['Colômbia', 'Bogotá'], ['Venezuela', 'Caracas'], ['Uruguai', 'Montevidéu'], ['Paraguai', 'Assunção'], ['Bolívia', 'La Paz'], ['Equador', 'Quito'], ['México', 'Cidade do México'], ['Estados Unidos', 'Washington'], ['Canadá', 'Ottawa'], ['Cuba', 'Havana'], ['Portugal', 'Lisboa'], ['Espanha', 'Madri'], ['França', 'Paris'], ['Itália', 'Roma'], ['Alemanha', 'Berlim'], ['Reino Unido', 'Londres'], ['Irlanda', 'Dublin'], ['Holanda', 'Amsterdã'], ['Bélgica', 'Bruxelas'], ['Suíça', 'Berna'], ['Áustria', 'Viena'], ['Grécia', 'Atenas'], ['Suécia', 'Estocolmo'], ['Noruega', 'Oslo'], ['Dinamarca', 'Copenhague'], ['Finlândia', 'Helsinque'], ['Polônia', 'Varsóvia'], ['Rússia', 'Moscou'], ['Ucrânia', 'Kiev'], ['Turquia', 'Ancara'], ['Egito', 'Cairo'], ['Marrocos', 'Rabat'], ['Nigéria', 'Abuja'], ['África do Sul', 'Pretória'], ['Quênia', 'Nairóbi'], ['Angola', 'Luanda'], ['Moçambique', 'Maputo'], ['Japão', 'Tóquio'], ['China', 'Pequim'], ['Coreia do Sul', 'Seul'], ['Índia', 'Nova Délhi'], ['Tailândia', 'Bangcoc'], ['Vietnã', 'Hanói'], ['Indonésia', 'Jacarta'], ['Austrália', 'Camberra'], ['Nova Zelândia', 'Wellington'], ['Arábia Saudita', 'Riad'], ['Irã', 'Teerã'], ['Israel', 'Jerusalém'], ['Paquistão', 'Islamabad'], ['Filipinas', 'Manila'], ['Islândia', 'Reykjavík'], ['Hungria', 'Budapeste'], ['República Tcheca', 'Praga'], ['Romênia', 'Bucareste'], ['Jamaica', 'Kingston'], ['Costa Rica', 'San José']]
const ESTADOS = [['Acre', 'AC', 'Rio Branco'], ['Alagoas', 'AL', 'Maceió'], ['Amapá', 'AP', 'Macapá'], ['Amazonas', 'AM', 'Manaus'], ['Bahia', 'BA', 'Salvador'], ['Ceará', 'CE', 'Fortaleza'], ['Distrito Federal', 'DF', 'Brasília'], ['Espírito Santo', 'ES', 'Vitória'], ['Goiás', 'GO', 'Goiânia'], ['Maranhão', 'MA', 'São Luís'], ['Mato Grosso', 'MT', 'Cuiabá'], ['Mato Grosso do Sul', 'MS', 'Campo Grande'], ['Minas Gerais', 'MG', 'Belo Horizonte'], ['Pará', 'PA', 'Belém'], ['Paraíba', 'PB', 'João Pessoa'], ['Paraná', 'PR', 'Curitiba'], ['Pernambuco', 'PE', 'Recife'], ['Piauí', 'PI', 'Teresina'], ['Rio de Janeiro', 'RJ', 'Rio de Janeiro'], ['Rio Grande do Norte', 'RN', 'Natal'], ['Rio Grande do Sul', 'RS', 'Porto Alegre'], ['Rondônia', 'RO', 'Porto Velho'], ['Roraima', 'RR', 'Boa Vista'], ['Santa Catarina', 'SC', 'Florianópolis'], ['São Paulo', 'SP', 'São Paulo'], ['Sergipe', 'SE', 'Aracaju'], ['Tocantins', 'TO', 'Palmas']]
const DDD = { 11: 'SP', 12: 'SP', 13: 'SP', 14: 'SP', 15: 'SP', 16: 'SP', 17: 'SP', 18: 'SP', 19: 'SP', 21: 'RJ', 22: 'RJ', 24: 'RJ', 27: 'ES', 28: 'ES', 31: 'MG', 32: 'MG', 33: 'MG', 34: 'MG', 35: 'MG', 37: 'MG', 38: 'MG', 41: 'PR', 42: 'PR', 43: 'PR', 44: 'PR', 45: 'PR', 46: 'PR', 47: 'SC', 48: 'SC', 49: 'SC', 51: 'RS', 53: 'RS', 54: 'RS', 55: 'RS', 61: 'DF', 62: 'GO', 63: 'TO', 64: 'GO', 65: 'MT', 66: 'MT', 67: 'MS', 68: 'AC', 69: 'RO', 71: 'BA', 73: 'BA', 74: 'BA', 75: 'BA', 77: 'BA', 79: 'SE', 81: 'PE', 82: 'AL', 83: 'PB', 84: 'RN', 85: 'CE', 86: 'PI', 87: 'PE', 88: 'CE', 89: 'PI', 91: 'PA', 92: 'AM', 93: 'PA', 94: 'PA', 95: 'RR', 96: 'AP', 97: 'AM', 98: 'MA', 99: 'MA' }
const EMOJI = [['🦁👑', 'O Rei Leão'], ['🚢🧊💔', 'Titanic'], ['🕷️🧑', 'Homem-Aranha'], ['🐠🔍', 'Procurando Nemo'], ['❄️👸⛄', 'Frozen'], ['🦖🏝️', 'Jurassic Park'], ['🧙‍♂️⚡👓', 'Harry Potter'], ['👻🚫', 'Os Caça-Fantasmas'], ['🧟‍♂️🌎', 'Guerra Mundial Z'], ['🐀👨‍🍳', 'Ratatouille'], ['🎈🏠👴', 'Up'], ['🤖❤️🌱', 'Wall-E'], ['🧸🤠🚀', 'Toy Story'], ['🦇🧔', 'Batman'], ['💍🌋', 'O Senhor dos Anéis'], ['🔨⚡', 'Thor'], ['🐼🥋', 'Kung Fu Panda'], ['👨‍🚀🌽', 'Interestelar'], ['🦈🏖️', 'Tubarão'], ['🏎️⚡', 'Carros'], ['🧞‍♂️🪔', 'Aladdin'], ['🐉🏠', 'Como Treinar o Seu Dragão'], ['🧜‍♀️🌊', 'A Pequena Sereia'], ['👹💚🧅', 'Shrek'], ['🕶️💊🐇', 'Matrix'], ['🌹👹', 'A Bela e a Fera'], ['🐒🌴🎶', 'Tarzan'], ['🧠😢😡😀', 'Divertida Mente'], ['🐟🔁', 'Procurando Dory'], ['🌌⚔️', 'Star Wars'], ['🏴‍☠️🌊⚓', 'Piratas do Caribe'], ['🍫🏭', 'A Fantástica Fábrica de Chocolate'], ['👽📞🏠', 'E.T.'], ['🐘🎪👂', 'Dumbo'], ['🦊🐰🚔', 'Zootopia'], ['👨‍👩‍👧‍👦🦸', 'Os Incríveis'], ['🐻🍯', 'Ursinho Pooh'], ['☠️🎸🌼', 'Viva – A Vida é uma Festa'], ['🐧🕺', 'Happy Feet'], ['🟡👓👖', 'Meu Malvado Favorito']]
const SIGLAS = [['ONU', 'Organização das Nações Unidas'], ['CPF', 'Cadastro de Pessoas Físicas'], ['SUS', 'Sistema Único de Saúde'], ['ENEM', 'Exame Nacional do Ensino Médio'], ['CNH', 'Carteira Nacional de Habilitação'], ['IBGE', 'Instituto Brasileiro de Geografia e Estatística'], ['FIFA', 'Federação Internacional de Futebol'], ['NASA', 'Administração Nacional da Aeronáutica e Espaço'], ['DNA', 'Ácido desoxirribonucleico'], ['PIB', 'Produto Interno Bruto'], ['INSS', 'Instituto Nacional do Seguro Social'], ['FGTS', 'Fundo de Garantia do Tempo de Serviço'], ['CLT', 'Consolidação das Leis do Trabalho'], ['STF', 'Supremo Tribunal Federal'], ['OMS', 'Organização Mundial da Saúde'], ['CEP', 'Código de Endereçamento Postal'], ['UTI', 'Unidade de Terapia Intensiva'], ['PIX', 'Pagamento instantâneo do Banco Central'], ['IPVA', 'Imposto sobre a Propriedade de Veículos Automotores'], ['MEI', 'Microempreendedor Individual'], ['CNPJ', 'Cadastro Nacional da Pessoa Jurídica'], ['RG', 'Registro Geral'], ['ONG', 'Organização Não Governamental'], ['USB', 'Universal Serial Bus'], ['GPS', 'Sistema de Posicionamento Global'], ['Wi-Fi', 'Wireless Fidelity'], ['PDF', 'Portable Document Format'], ['LED', 'Diodo Emissor de Luz'], ['DETRAN', 'Departamento Estadual de Trânsito'], ['IPTU', 'Imposto Predial e Territorial Urbano']]
const PROVERBIOS = [['Água mole em pedra dura', 'tanto bate até que fura'], ['Quem tem boca', 'vai a Roma'], ['De grão em grão', 'a galinha enche o papo'], ['Mais vale um pássaro na mão', 'do que dois voando'], ['Quem com ferro fere', 'com ferro será ferido'], ['Em casa de ferreiro', 'espeto de pau'], ['Cão que ladra', 'não morde'], ['Quem não tem cão', 'caça com gato'], ['A pressa é inimiga', 'da perfeição'], ['Quem espera', 'sempre alcança'], ['Deus ajuda', 'quem cedo madruga'], ['Diga-me com quem andas', 'e te direi quem és'], ['Quem semeia vento', 'colhe tempestade'], ['Mentira tem', 'perna curta'], ['Quem ri por último', 'ri melhor'], ['Antes tarde', 'do que nunca'], ['O que os olhos não veem', 'o coração não sente'], ['Cada macaco', 'no seu galho'], ['Filho de peixe', 'peixinho é'], ['Pau que nasce torto', 'nunca se endireita'], ['Gato escaldado', 'tem medo de água fria'], ['Quem procura', 'acha'], ['Há males', 'que vêm para o bem'], ['Casa de ferreiro', 'espeto de pau'], ['Quem não chora', 'não mama'], ['Depois da tempestade', 'vem a bonança'], ['A cavalo dado', 'não se olham os dentes'], ['Quem vê cara', 'não vê coração'], ['Errar é', 'humano'], ['Uma andorinha só', 'não faz verão']]
const ENIGMAS = [['O que é, o que é? Tem dentes mas não morde.', 'pente'], ['O que é, o que é? Quanto mais se tira, maior fica.', 'buraco'], ['O que é, o que é? Cai em pé e corre deitado.', 'chuva'], ['O que é, o que é? Tem pescoço mas não tem cabeça.', 'garrafa'], ['O que é, o que é? Anda com os pés na cabeça.', 'piolho'], ['O que é, o que é? Quanto mais seca, mais molhada fica.', 'toalha'], ['O que é, o que é? Tem cidades sem casas, rios sem água e florestas sem árvores.', 'mapa'], ['O que é, o que é? Sobe e desce mas não sai do lugar.', 'escada'], ['O que é, o que é? Tem asa mas não voa, tem bico mas não bica.', 'bule'], ['O que é, o que é? Está sempre no meio do ovo.', 'v'], ['O que é, o que é? Nasce grande e morre pequeno.', 'lapis'], ['O que é, o que é? Tem coroa mas não é rei, tem escamas mas não é peixe.', 'abacaxi'], ['O que é, o que é? Quanto mais cresce, menos se vê.', 'escuridao'], ['O que é, o que é? Tem olhos mas não vê.', 'agulha'], ['O que é, o que é? É seu, mas os outros usam mais do que você.', 'nome'], ['O que é, o que é? Passa a vida na janela e mesmo dentro de casa está fora dela.', 'botao'], ['O que é, o que é? Feito para andar mas não anda.', 'rua'], ['O que é, o que é? Tem cabeça, tem dente, não é bicho nem é gente.', 'alho'], ['O que é, o que é? Tem um olho só e vê o mundo inteiro.', 'sol'], ['O que é, o que é? Enche uma casa mas não enche uma mão.', 'luz'], ['O que é, o que é? Quanto mais quente, mais fresco é.', 'pao'], ['O que é, o que é? Fica cheio de boca para baixo e vazio de boca para cima.', 'chapeu'], ['O que é, o que é? Tem barba mas não é homem, tem dentes mas não é gente.', 'milho'], ['O que é, o que é? Responde sem perguntar nada.', 'eco'], ['O que é, o que é? Vive no mar, é estrela e não brilha.', 'estrela do mar']]
const INGLES = [['apple', 'maçã'], ['house', 'casa'], ['dog', 'cachorro'], ['butterfly', 'borboleta'], ['window', 'janela'], ['kitchen', 'cozinha'], ['strawberry', 'morango'], ['chair', 'cadeira'], ['bridge', 'ponte'], ['cloud', 'nuvem'], ['knife', 'faca'], ['spoon', 'colher'], ['mirror', 'espelho'], ['pillow', 'travesseiro'], ['weather', 'tempo'], ['beach', 'praia'], ['mountain', 'montanha'], ['library', 'biblioteca'], ['bread', 'pão'], ['cheese', 'queijo'], ['tooth', 'dente'], ['shoulder', 'ombro'], ['knee', 'joelho'], ['rain', 'chuva'], ['snow', 'neve'], ['rabbit', 'coelho'], ['turtle', 'tartaruga'], ['spider', 'aranha'], ['bird', 'pássaro'], ['horse', 'cavalo'], ['cow', 'vaca'], ['school', 'escola'], ['teacher', 'professor'], ['friend', 'amigo'], ['happy', 'feliz'], ['tired', 'cansado'], ['hungry', 'com fome'], ['brave', 'corajoso'], ['ugly', 'feio'], ['empty', 'vazio'], ['key', 'chave'], ['lock', 'fechadura'], ['wallet', 'carteira'], ['shoe', 'sapato'], ['sky', 'céu'], ['moon', 'lua'], ['star', 'estrela'], ['tree', 'árvore'], ['flower', 'flor'], ['ocean', 'oceano']]
const ELEMENTOS = [['H', 'Hidrogênio'], ['He', 'Hélio'], ['Li', 'Lítio'], ['C', 'Carbono'], ['N', 'Nitrogênio'], ['O', 'Oxigênio'], ['F', 'Flúor'], ['Ne', 'Neônio'], ['Na', 'Sódio'], ['Mg', 'Magnésio'], ['Al', 'Alumínio'], ['Si', 'Silício'], ['P', 'Fósforo'], ['S', 'Enxofre'], ['Cl', 'Cloro'], ['K', 'Potássio'], ['Ca', 'Cálcio'], ['Fe', 'Ferro'], ['Cu', 'Cobre'], ['Zn', 'Zinco'], ['Ag', 'Prata'], ['Au', 'Ouro'], ['Hg', 'Mercúrio'], ['Pb', 'Chumbo'], ['Sn', 'Estanho'], ['Ni', 'Níquel'], ['I', 'Iodo'], ['U', 'Urânio'], ['Pt', 'Platina'], ['Ra', 'Rádio'], ['Br', 'Bromo'], ['Cr', 'Cromo'], ['Mn', 'Manganês'], ['Co', 'Cobalto'], ['Ti', 'Titânio'], ['W', 'Tungstênio'], ['Ar', 'Argônio'], ['Kr', 'Criptônio'], ['B', 'Boro'], ['Be', 'Berílio']]
const VF = [['O coração de um camarão fica na cabeça.', true], ['A Grande Muralha da China é visível a olho nu da Lua.', false], ['Os polvos têm três corações.', true], ['O Brasil é o maior país da América do Sul.', true], ['Raios nunca caem duas vezes no mesmo lugar.', false], ['O mel nunca estraga.', true], ['Peixe-dourado tem memória de 3 segundos.', false], ['A Lua tem terremotos (lunamotos).', true], ['O Monte Everest é a montanha mais alta do planeta medindo do nível do mar.', true], ['Os humanos usam só 10% do cérebro.', false], ['As bananas são radioativas (um pouquinho).', true], ['O Sol é uma estrela.', true], ['Os morcegos são cegos.', false], ['A água ferve a 100 °C ao nível do mar.', true], ['Vênus é o planeta mais quente do Sistema Solar.', true], ['O Rio Amazonas é o maior rio do mundo em volume de água.', true], ['Pinguins vivem no Polo Norte.', false], ['Os tomates são frutas.', true], ['O avestruz enterra a cabeça na areia quando tem medo.', false], ['O corpo humano adulto tem 206 ossos.', true], ['O Brasil já ganhou 5 Copas do Mundo de futebol.', true], ['Os tubarões são mamíferos.', false], ['A Austrália é maior que a Lua em largura.', true], ['O diamante é feito de carbono.', true], ['Os camaleões mudam de cor só para se camuflar.', false], ['Leite de vaca é naturalmente branco por causa da caseína.', true], ['A Torre Eiffel fica mais alta no verão.', true], ['Napoleão era muito baixinho para a época.', false], ['As formigas não dormem.', false], ['Existe mais de um tipo de sangue O.', true], ['Os girassóis seguem o Sol quando jovens.', true], ['O Japão é formado por mais de 6 mil ilhas.', true], ['Uma colher de mel equivale ao trabalho de vida de 12 abelhas.', true], ['Os elefantes são os únicos animais que não pulam.', false], ['O vidro é um líquido que escorre muito devagar.', false], ['Coala é um tipo de urso.', false], ['O Saara é o maior deserto do mundo.', false], ['A unha cresce mais rápido nas mãos do que nos pés.', true], ['A língua é o músculo mais forte do corpo.', false], ['Um dia em Vênus é mais longo que um ano em Vênus.', true]]
const TERMO = 'abrir acaso achar agora aguas ainda alado alema algum altar amigo ampla andar anexo anjos antes apoio aquem arara areia arroz asilo assim atomo atual avela aviao azedo baile baixo balao banco barco beijo bolsa bomba bravo breve burro cabra caixa calmo campo canal canto carga carne carta casal causa cerca certo chave chefe cheio chuva cinto circo clara cobra coisa corda corpo costa couro crime cruel culpa curso dados dedos denso dente digno disco doces drama duplo duros elite enfim entre ervas esqui etapa exato exito fardo farol fatal favor feliz festa fibra ficar filho final firme fluxo folha forca forno forte frase fruta fumar fundo furia gaita galho ganso garfo gente gesto girar globo golpe gordo gosto graca grama grato grito grupo guiar haver hiato hotel ideal idoso igual ilhas impor irmao jeito jogar joias jovem judeu juizo junto justo lagoa lapis larva latim legal leite lento letra leve libra limao linha lista livro lixos locus logos lojas louco lugar lunar macio magia maior malha mamae manga mansa massa medir meiga melao menor mente mesmo metro mexer milho mimos missa moeda moral morro motor mudar muito museu nadar navio negro nervo nobre noite norte nuvem obvio odiar oeste olhar ombro ontem opera ordem ossos ouvir ovelha padre palco papel parte pasta pausa pedra peixe pente perna pilha pinta pisar placa plano poder poema ponte porco porta posse prato prazo preto primo prova pular quase queda quilo radio raiva ramos rapaz razao regra reino remar renda rever risco ritmo robos rocha roupa ruido saber sabor saida salto samba santo seiva selva senha sinal sobra sobre sonho sorte suave sujar tanto tarde tempo terra texto tigre tinta tocar torre trigo trono turma unido urubu vagas valor vapor vasco velho venda verbo verde vidro vinho viola virus visao vista viver vocal volta zebra'.split(' ').filter(w => w.length === 5)
const FRASES = ['O rato roeu a roupa do rei de Roma', 'Três pratos de trigo para três tigres tristes', 'A vida é uma festa e eu sou o convidado de honra', 'Quem não arrisca não petisca', 'Hoje é dia de pizza com refrigerante gelado', 'O sabiá sabia assobiar', 'Nunca subestime o poder de um cochilo', 'O tempo voa quando a gente se diverte', 'Bom dia grupo, cheguei com café e pão de queijo', 'Meu cachorro come mais do que eu', 'A segunda-feira chegou de novo sem avisar', 'Um elefante incomoda muita gente', 'Paralelepípedo é uma palavra difícil de digitar', 'O sol nasceu quadrado para quem dormiu tarde', 'Pato pateta pintou a porta da pracinha']
const ADEDONHA = ['Nome', 'Animal', 'Cor', 'Fruta', 'País', 'Cidade', 'Objeto', 'Profissão', 'Marca', 'Comida', 'Filme', 'Parte do corpo', 'Cantor(a)', 'Esporte', 'Time', 'Verbo', 'Coisa da escola', 'Celebridade']
const SLOT = ['🍒', '🍋', '🍇', '🔔', '⭐', '💎', '7️⃣']
// perguntas reserva (se a IA falhar)
const BANCO = {
  geral: [['Qual é o maior planeta do Sistema Solar?', ['Júpiter', 'Saturno', 'Terra', 'Netuno'], 0], ['Quantos minutos tem um dia?', ['1.440', '1.240', '1.600', '960'], 0], ['Quem pintou a Mona Lisa?', ['Leonardo da Vinci', 'Picasso', 'Van Gogh', 'Michelangelo'], 0]],
  historia: [['Em que ano o Brasil foi descoberto pelos portugueses?', ['1500', '1492', '1822', '1600'], 0], ['Quem proclamou a independência do Brasil?', ['Dom Pedro I', 'Tiradentes', 'Dom Pedro II', 'Getúlio Vargas'], 0], ['Qual civilização construiu Machu Picchu?', ['Incas', 'Maias', 'Astecas', 'Egípcios'], 0]],
  ciencia: [['Qual gás as plantas absorvem na fotossíntese?', ['Gás carbônico', 'Oxigênio', 'Hidrogênio', 'Nitrogênio'], 0], ['Qual é o osso mais longo do corpo humano?', ['Fêmur', 'Tíbia', 'Úmero', 'Rádio'], 0], ['Qual a velocidade aproximada da luz?', ['300 mil km/s', '30 mil km/s', '3 mil km/s', '1 milhão km/s'], 0]],
  geografia: [['Qual é o maior oceano do mundo?', ['Pacífico', 'Atlântico', 'Índico', 'Ártico'], 0], ['Qual é o estado mais populoso do Brasil?', ['São Paulo', 'Minas Gerais', 'Rio de Janeiro', 'Bahia'], 0], ['Em que continente fica o Egito?', ['África', 'Ásia', 'Europa', 'Oceania'], 0]],
  futebol: [['Quantas Copas do Mundo o Brasil ganhou?', ['5', '4', '6', '3'], 0], ['Em que país foi a Copa de 2014?', ['Brasil', 'Alemanha', 'Rússia', 'África do Sul'], 0], ['Quantos jogadores cada time tem em campo?', ['11', '10', '12', '9'], 0]],
  cinema: [['Qual filme tem o personagem Simba?', ['O Rei Leão', 'Mogli', 'Tarzan', 'Madagascar'], 0], ['Quem dirigiu "Titanic" (1997)?', ['James Cameron', 'Steven Spielberg', 'Christopher Nolan', 'Martin Scorsese'], 0], ['Qual é o nome do cowboy de Toy Story?', ['Woody', 'Buzz', 'Andy', 'Jessie'], 0]],
  biblia: [['Quem construiu a arca?', ['Noé', 'Moisés', 'Abraão', 'Davi'], 0], ['Quantos apóstolos Jesus escolheu?', ['12', '10', '7', '40'], 0], ['Quem derrotou o gigante Golias?', ['Davi', 'Sansão', 'Saul', 'Salomão'], 0]],
  games: [['Qual é o nome do encanador mais famoso dos games?', ['Mario', 'Luigi', 'Wario', 'Toad'], 0], ['Em que jogo você constrói com blocos e enfrenta Creepers?', ['Minecraft', 'Roblox', 'Fortnite', 'Terraria'], 0], ['Qual empresa criou o PlayStation?', ['Sony', 'Nintendo', 'Microsoft', 'Sega'], 0]],
  portugues: [['Qual é o plural de "cidadão"?', ['cidadãos', 'cidadões', 'cidadães', 'cidadõis'], 0], ['Qual palavra está escrita corretamente?', ['exceção', 'excessão', 'esceção', 'exessão'], 0], ['"Mas" ou "mais": "Eu queria ir, ___ choveu."', ['mas', 'mais', 'más', 'mais que'], 0]],
  musica: [['Quem é conhecido como o "Rei do Pop"?', ['Michael Jackson', 'Elvis Presley', 'Prince', 'Freddie Mercury'], 0], ['Qual ritmo nasceu no Brasil?', ['Samba', 'Tango', 'Reggae', 'Salsa'], 0], ['Quantas cordas tem um violão comum?', ['6', '4', '5', '7'], 0]],
  animais: [['Qual é o maior animal do mundo?', ['Baleia-azul', 'Elefante', 'Tubarão-baleia', 'Girafa'], 0], ['Quantas patas tem uma aranha?', ['8', '6', '10', '4'], 0], ['Qual animal é conhecido como "rei da selva"?', ['Leão', 'Tigre', 'Elefante', 'Gorila'], 0]],
}
const TEMAS = { historia: 'História (Brasil e mundo)', ciencia: 'Ciências (biologia, física, química, espaço)', geografia: 'Geografia (Brasil e mundo)', futebol: 'Futebol (Brasil e mundo)', cinema: 'Cinema, séries e desenhos', biblia: 'Bíblia (conhecimentos gerais, respeitoso)', games: 'Videogames', portugues: 'Língua portuguesa (gramática e ortografia)', musica: 'Música (brasileira e internacional)', animais: 'Animais e natureza', geral: 'Conhecimentos gerais' }

export function addGames(add, c) {
  const cat = 'Jogos e quizzes'
  const rounds = new Map() // chatKey -> rodada aberta { ans[], show, hint, pts, check, onText, timer }
  const recent = new Map() // chatKey -> perguntas recentes (para nao repetir)
  globalThis.__gameOpen = key => { const r = rounds.get(key); return !!r && Date.now() - r.at < (r.ttl || 30 * 60e3) }

  // ---------------------------------------------------------------- pontos e moedas (por conversa)
  const board = key => { c.db.d.games ||= {}; return (c.db.d.games[key] ||= {}) }
  const me = ctx => { const b = board(ctx.chatKey), id = ctx.phone || ctx.sender || 'eu'; const p = (b[id] ||= { n: ctx.name || id, pts: 0, coins: 100, wins: 0 }); if (ctx.name) p.n = ctx.name; return p }
  let saveT = null; const save = () => { clearTimeout(saveT); saveT = setTimeout(() => c.db.save?.(), 3000) }
  const award = (ctx, pts) => { const p = me(ctx); p.pts += pts; p.coins += pts; p.wins++; save(); return p }
  const seen = (key, q) => { const l = recent.get(key) || []; l.push(q); recent.set(key, l.slice(-30)); return l }

  /** mensagem ao vivo (editavel); sem suporte, manda mensagens novas */
  const live = ctx => { const R = ctx.reply; return R.live ? t => R.live(t) : async t => { await R.text(t); return { update: x => R.text(x), remove: async () => {} } } }
  const bar = (p, n = 10) => '▰'.repeat(Math.max(0, Math.min(n, Math.round(p * n)))) + '▱'.repeat(Math.max(0, n - Math.round(p * n)))
  const clock = r => { const left = Math.max(0, Math.ceil(((r.limit || 90) * 1000 - (Date.now() - r.at)) / 1000)); return `⏳ ${bar(left / (r.limit || 90))} *${left}s*` }
  /** fecha a pergunta ao vivo com o resultado (o relogio para) */
  const close = (r, line) => { clearInterval(r.tick); clearTimeout(r.timer); if (r.h && r.q) r.h.update(`${r.q}\n\n${line}`).catch(() => {}) }
  /** abre uma rodada de pergunta e resposta; a pergunta em texto vira mensagem ao vivo com relogio */
  const ask = async (ctx, r, send) => {
    const old = rounds.get(ctx.chatKey); if (old) { clearTimeout(old.timer); clearInterval(old.tick) }
    r = { pts: 10, ttl: 3 * 60e3, ...r, at: Date.now(), ans: (r.ans || []).filter(Boolean) }
    rounds.set(ctx.chatKey, r)
    const R = ctx.reply, mk = live(ctx)
    ctx.reply = new Proxy(R, { get: (o, k) => k === 'text' && !r.h ? async t => { r.q = t; r.h = await mk(t + (r.limit !== 0 ? '\n\n' + clock(r) : '')) } : o[k] })
    try { await send() } finally { ctx.reply = R }
    if (r.limit !== 0) {
      if (r.h) { r.tick = setInterval(() => { if (rounds.get(ctx.chatKey) !== r) return clearInterval(r.tick); r.h.update(r.q + '\n\n' + clock(r)).catch(() => {}) }, 10_000); r.tick.unref?.() }
      r.timer = setTimeout(() => { if (rounds.get(ctx.chatKey) !== r) return; rounds.delete(ctx.chatKey); close(r, `⏰ *Tempo esgotado!* Resposta: *${r.show}*`); R.text(`⏰ *Tempo esgotado!*\nResposta: *${r.show}*${r.extra ? NL + r.extra : ''}`).catch(() => {}); r.after?.(ctx) }, (r.limit || 90) * 1000)
      r.timer.unref?.()
    }
  }
  const win = async (ctx, r) => {
    rounds.delete(ctx.chatKey)
    const fast = Date.now() - r.at < 10e3 ? 5 : 0, p = award(ctx, r.pts + fast), secs = ((Date.now() - r.at) / 1000).toFixed(1)
    close(r, `✅ *${ctx.name || 'Alguém'}* acertou em ${secs}s: *${r.show}*`)
    await ctx.reply.text(`🎉 *${ctx.name || 'Você'} acertou!*${fast ? ' ⚡ +5 de rapidez' : ''}\n✅ ${r.show}${r.extra ? NL + r.extra : ''}\n\n🏅 +${r.pts + fast} pontos (total ${p.pts}) · 🪙 ${p.coins}`)
    await r.after?.(ctx)
  }
  /** tenta a resposta (do /r ou de mensagem comum). Retorna true se tratou. */
  const tryAnswer = async (ctx, text, explicit) => {
    const r = rounds.get(ctx.chatKey); if (!r || Date.now() - r.at > (r.ttl || 30 * 60e3)) { if (r) rounds.delete(ctx.chatKey); return false }
    if (r.onText) { if (!r.h && r.board) r.h = await live(ctx)(r.board(r)); const ok = await r.onText(ctx, text, explicit); persist(); return ok }
    const ok = r.check ? r.check(text) : r.ans.some(a => near(text, a))
    if (ok) { await win(ctx, r); return true }
    if (explicit) await ctx.reply.text(pick(['❌ Errou!', '❌ Não é isso...', '❌ Quase... ou não 😅', '❌ Tente de novo!']))
    return explicit
  }
  c.gameAnswer = async ctx => { const t = String(ctx.text || '').trim(); if (!t || t.length > 60 || /^[/!.#]/.test(t)) return false; try { const ok = await tryAnswer(ctx, t, false); if (ok) c.log?.info(`🎮 jogada de ${ctx.name || ctx.chatKey}: ${t.slice(0, 20)}`); return ok } catch (e) { c.log?.warn('jogo: ' + e.message); return false } }
  const mc = (q, opts, right, extra) => { const o = shuffle(opts.map((t, i) => ({ t, ok: i === right }))), k = o.findIndex(x => x.ok); return { text: `${q}\n\n${o.map((x, i) => `*${L[i]})* ${x.t}`).join(NL)}`, ans: [L[k], o[k].t], show: `${L[k]}) ${o[k].t}`, check: g => { const n = clean(g); return n === L[k].toLowerCase() || near(g, o[k].t) }, extra } }

  // ---------------------------------------------------------------- comandos gerais
  add(['r', 'resposta', 'resp'], cat, 'Responde a pergunta/jogo aberto (você também pode só digitar a resposta).', '/r Paris', async (ctx, a) => { if (!a) throw E('Escreva a resposta. Ex: */r Paris*'); if (!(await tryAnswer(ctx, a, true))) await ctx.reply.text('🤷 Nenhum jogo aberto agora. Veja */jogos*') })
  add(['pista', 'dicajogo', 'ajudinha'], cat, 'Mostra uma dica da pergunta aberta (vale menos pontos).', '/pista', async ctx => {
    const r = rounds.get(ctx.chatKey); if (!r || r.onText) throw E('Nenhuma pergunta aberta. Veja */jogos*')
    const a = String(r.hintOf || r.ans.at(-1) || ''); r.pts = Math.max(3, r.pts - 4)
    await ctx.reply.text('💡 *Dica:* ' + (r.hint || [...a].map((ch, i) => /\s/.test(ch) ? '  ' : i === 0 || i % 4 === 0 ? ch.toUpperCase() : '_').join(' ')) + `\n_(agora vale ${r.pts} pontos)_`)
  })
  add(['pular', 'desisto', 'revelar'], cat, 'Desiste da pergunta/jogo aberto e mostra a resposta.', '/pular', async ctx => {
    const r = rounds.get(ctx.chatKey); if (!r) throw E('Nenhum jogo aberto.'); rounds.delete(ctx.chatKey); close(r, `🏳️ Pulada. Resposta: *${r.show}*`); if (r.h && r.board) r.h.update(r.board(r) + `\n\n🏳️ Desistiram! ${r.show ? 'Era *' + r.show + '*' : ''}`).catch(() => {})
    await ctx.reply.text(`🏳️ A resposta era: *${r.show}*${r.extra ? NL + r.extra : ''}`); await r.after?.(ctx)
  })
  add(['ranking', 'placar', 'pontos'], cat, 'Ranking de pontos dos jogos nesta conversa.', '/ranking', async ctx => {
    const l = Object.values(board(ctx.chatKey)).filter(p => p.pts > 0).sort((x, y) => y.pts - x.pts).slice(0, 10)
    if (!l.length) return ctx.reply.text('🏆 Ninguém pontuou ainda. Comece com */jogos*!')
    await ctx.reply.text('🏆 *Ranking*\n\n' + l.map((p, i) => `${['🥇', '🥈', '🥉'][i] || `${i + 1}.`} ${p.n} – *${p.pts}* pts · ${p.wins} acertos`).join(NL))
  })
  add(['saldo', 'carteira', 'minhasmoedas'], cat, 'Suas moedas 🪙 (ganhe nos quizzes e na /diaria; use no /slot, /blackjack e /roletacassino).', '/saldo', async ctx => { const p = me(ctx); await ctx.reply.text(`👛 *${p.n}*\n🪙 ${p.coins} moedas\n🏅 ${p.pts} pontos · ${p.wins} acertos`) })
  add(['diaria', 'bonus', 'recompensa'], cat, 'Pega suas moedas grátis do dia.', '/diaria', async ctx => {
    const p = me(ctx); if (p.day === today()) return ctx.reply.text('⏳ Você já pegou a diária hoje. Volte amanhã! 😉')
    const v = 50 + Math.floor(Math.random() * 151); p.day = today(); p.coins += v; save(); await ctx.reply.text(`🎁 Diária: *+${v}* 🪙\nSaldo: ${p.coins} moedas`)
  })
  const bet = (ctx, a, min = 10) => { const p = me(ctx), v = /tudo|all/i.test(a) ? p.coins : Math.floor(+(String(a).match(/\d+/) || [min])[0]); if (v < 1) throw E('Aposta inválida.'); if (v > p.coins) throw E(`Você só tem ${p.coins} 🪙. Pegue a */diaria* ou jogue quizzes!`); return [p, v] }

  // ---------------------------------------------------------------- quizzes locais
  add(['quizcapital', 'capitais', 'capital'], cat, 'Qual é a capital deste país?', '/quizcapital', async ctx => { const [p, cap] = pick(CAPITAIS); await ask(ctx, { ans: [cap], show: cap }, () => ctx.reply.text(`🌍 *Qual é a capital deste país?*\n\n👉 *${p}*\n\n_responda no chat · /pista · /pular_`)) })
  add(['quizestado', 'capitalestado', 'estados'], cat, 'Capitais dos estados brasileiros.', '/quizestado', async ctx => {
    const [st, uf, cap] = pick(ESTADOS); if (Math.random() < 0.5) return ask(ctx, { ans: [cap], show: cap }, () => ctx.reply.text(`🇧🇷 *Qual é a capital deste estado?*\n\n👉 *${st}*`))
    await ask(ctx, { ans: [st, uf], show: `${st} (${uf})`, hintOf: st }, () => ctx.reply.text(`🇧🇷 *${cap} é a capital de qual estado?*`))
  })
  add(['quizddd', 'adivinheddd', 'dddquiz'], cat, 'De qual estado é este DDD?', '/quizddd', async ctx => { const [d, uf] = pick(Object.entries(DDD)), e = ESTADOS.find(x => x[1] === uf); await ask(ctx, { ans: [uf, e[0]], show: `${e[0]} (${uf})`, hintOf: e[0] }, () => ctx.reply.text(`📞 *DDD ${d} é de qual estado?*`)) })
  let COUNTRIES = null
  const countries = async () => COUNTRIES ||= (await json('https://raw.githubusercontent.com/mledoze/countries/master/countries.json', 20000)).filter(x => x.independent && x.area > 20000).map(x => ({ cc: x.cca2.toLowerCase(), names: [x.translations?.por?.common, x.translations?.por?.official, x.name.common, ...(x.altSpellings || []).filter(s => s.length > 3)].filter(Boolean), pt: x.translations?.por?.common || x.name.common }))
  add(['quizbandeira', 'bandeira', 'bandeiras'], cat, 'De qual país é esta bandeira?', '/quizbandeira', async ctx => {
    const p = pick(await countries()), img = await sharp(await buf(`https://flagcdn.com/w640/${p.cc}.png`)).flatten({ background: '#fff' }).extend({ top: 30, bottom: 30, left: 30, right: 30, background: '#f1f1f1' }).jpeg({ quality: 90 }).toBuffer()
    await ask(ctx, { ans: p.names, show: p.pt, hintOf: p.pt }, () => ctx.reply.image(img, '🏳️ *De qual país é esta bandeira?*\n_responda no chat · /pista · /pular_'))
  })
  add(['quizemoji', 'emojifilme', 'adivinheofilme'], cat, 'Adivinhe o filme pelos emojis.', '/quizemoji', async ctx => { const [e, f] = pick(EMOJI); await ask(ctx, { ans: [f, f.replace(/^(o|a|os|as) /i, '')], show: f, check: g => near(g, f) || near(g, f.replace(/^(O|A|Os|As) /, '')) || (clean(g).length > 4 && clean(f).includes(clean(g))) }, () => ctx.reply.text(`🎬 *Qual é o filme?*\n\n${e}`)) })
  add(['quizmatematica', 'contas', 'matematica'], cat, 'Conta rápida! Quem responder primeiro ganha.', '/quizmatematica  ·  /quizmatematica dificil', async (ctx, a) => {
    const R = n => 2 + Math.floor(Math.random() * n), h = /dif/i.test(a), k = Math.floor(Math.random() * 4)
    const [x, y] = [R(h ? 90 : 20), R(h ? 40 : 12)], [q, v] = k === 0 ? [`${x} + ${y}`, x + y] : k === 1 ? [`${x + y} − ${y}`, x] : k === 2 ? [`${x} × ${y}`, x * y] : [`${x * y} ÷ ${y}`, x]
    const q2 = h ? `${q} + ${y}` : q, v2 = h ? v + y : v
    await ask(ctx, { ans: [String(v2)], show: String(v2), pts: h ? 12 : 6, limit: 45, check: g => +g.replace(/\D/g, '') === v2 && /\d/.test(g) }, () => ctx.reply.text(`🧮 *Quanto é ${q2}?*`))
  })
  add(['quiztabuada', 'tabuada', 'multiplicar'], cat, 'Tabuada relâmpago (até 10×10, ou a tabuada que você escolher).', '/quiztabuada  ·  /quiztabuada 7', async (ctx, a) => { const t = +(a.match(/\d+/) || [0])[0] || 2 + Math.floor(Math.random() * 8), y = 2 + Math.floor(Math.random() * 9); await ask(ctx, { ans: [String(t * y)], show: String(t * y), pts: 5, limit: 30, check: g => +g.replace(/\D/g, '') === t * y }, () => ctx.reply.text(`✖️ *${t} × ${y} = ?*`)) })
  const WORDS = ['abacaxi', 'borboleta', 'chocolate', 'elefante', 'girassol', 'helicoptero', 'jacare', 'laranja', 'macarrao', 'notebook', 'orquidea', 'pipoca', 'quadrado', 'relogio', 'sorvete', 'tartaruga', 'universo', 'vassoura', 'xicara', 'zebra', 'capivara', 'brigadeiro', 'travesseiro', 'geladeira', 'bicicleta', 'cachorro', 'computador', 'futebol', 'montanha', 'cozinha', 'janela', 'banana', 'tomate', 'abelha', 'baleia', 'castelo', 'dragao', 'escola', 'floresta', 'guitarra', 'hamburguer', 'igreja', 'joaninha', 'limonada', 'morango', 'navio', 'oceano', 'pinguim', 'rainha', 'sapato', 'telefone', 'vulcao', 'pastel', 'coxinha', 'feijoada', 'carnaval', 'praia', 'samba', 'cerveja', 'churrasco']
  add(['anagrama', 'embaralhada', 'palavraembaralhada'], cat, 'Desembaralhe a palavra!', '/anagrama', async ctx => { const w = pick(WORDS); let s; do s = shuffle([...w]).join(''); while (s === w); await ask(ctx, { ans: [w], show: w.toUpperCase(), check: g => clean(g).replace(/ /g, '') === w }, () => ctx.reply.text(`🔀 *Desembaralhe:*\n\n*${s.toUpperCase().split('').join(' ')}*\n_(${w.length} letras)_`)) })
  add(['quizsigla', 'siglas', 'oquesignifica'], cat, 'O que significa esta sigla?', '/quizsigla', async ctx => {
    const [s, f] = pick(SIGLAS), o = shuffle(SIGLAS.filter(x => x[1] !== f)).slice(0, 3).map(x => x[1]), q = mc(`🔤 *O que significa ${s}?*`, [f, ...o], 0)
    await ask(ctx, { ...q, pts: 8 }, () => ctx.reply.text(q.text))
  })
  add(['quizproverbio', 'proverbio', 'ditado'], cat, 'Complete o ditado popular.', '/quizproverbio', async ctx => { const [a, b] = pick(PROVERBIOS); await ask(ctx, { ans: [b], show: `${a} ${b}`, hintOf: b, check: g => near(g, b) || (clean(b).split(' ').length > 2 && clean(g).split(' ').filter(w => clean(b).split(' ').includes(w)).length >= Math.ceil(clean(b).split(' ').length * 0.7)) }, () => ctx.reply.text(`📜 *Complete o ditado:*\n\n"${a}..."`)) })
  add(['oqueeoquee', 'oqueoque', 'adivinhacao'], cat, 'O que é, o que é? Adivinhas clássicas.', '/oqueeoquee', async ctx => { const [q, r] = pick(ENIGMAS); await ask(ctx, { ans: [r, r.replace(/ do mar$/, '')], show: r, pts: 12, limit: 120 }, () => ctx.reply.text(`🤔 *${q}*`)) })
  add(['quizingles', 'ingles', 'traduza'], cat, 'Traduza a palavra do inglês.', '/quizingles', async ctx => { const [en, pt] = pick(INGLES); await ask(ctx, { ans: [pt], show: pt, pts: 6, limit: 45 }, () => ctx.reply.text(`🇺🇸 *Como se diz em português:* "${en}"?`)) })
  add(['quizquimica', 'elementos', 'tabelaperiodica'], cat, 'Elemento químico pelo símbolo.', '/quizquimica', async ctx => { const [s, n] = pick(ELEMENTOS); await ask(ctx, { ans: [n], show: `${s} = ${n}` }, () => ctx.reply.text(`⚗️ *Qual elemento químico tem o símbolo ${s}?*`)) })
  add(['verdadeirooufalso', 'vf', 'mitoouverdade'], cat, 'Verdadeiro ou falso? Responda V ou F.', '/vf', async ctx => { const [f, v] = pick(VF); await ask(ctx, { ans: [v ? 'verdadeiro' : 'falso'], show: v ? 'VERDADEIRO ✅' : 'FALSO ❌ (é mito!)', pts: 6, limit: 45, check: g => { const n = clean(g); return v ? /^(v|verdade|verdadeiro|sim|true)$/.test(n) : /^(f|falso|mito|nao|false)$/.test(n) } }, () => ctx.reply.text(`🧐 *Verdadeiro ou falso?*\n\n${f}\n\n_responda V ou F_`)) })
  add(['quizano', 'queano', 'adivinheoano'], cat, 'Em que ano isso aconteceu? (vale errar por até 3 anos)', '/quizano', async ctx => {
    const d = new Date(Date.now() - Math.random() * 365 * 864e5), mm = String(d.getMonth() + 1).padStart(2, '0'), dd = String(d.getDate()).padStart(2, '0')
    let l = []; for (const u of [`https://pt.wikipedia.org/api/rest_v1/feed/onthisday/selected/${mm}/${dd}`, `https://api.wikimedia.org/feed/v1/wikipedia/pt/onthisday/selected/${mm}/${dd}`]) { l = ((await json(u).catch(e => { c.log?.warn('quizano: ' + e.message); return {} })).selected || []).filter(e => e.year > 1500 && e.text.length < 260); if (l.length) break }
    if (!l.length) throw E('Não achei um fato agora. Tente de novo.')
    const e = pick(l), txt = e.text.replace(new RegExp(`\\b${e.year}\\b`, 'g'), '____')
    await ask(ctx, { ans: [String(e.year)], show: String(e.year), pts: 10, limit: 60, check: g => /^\d{3,4}$/.test(g.trim()) && Math.abs(+g - e.year) <= 3, extra: `📅 ${+dd}/${+mm}/${e.year}` }, () => ctx.reply.text(`📆 *Em que ano aconteceu?*\n\n${txt}\n\n_vale errar por até 3 anos_`))
  })
  add(['quizpokemon', 'quemeessepokemon', 'pokequiz'], cat, 'Quem é esse Pokémon? (silhueta)', '/quizpokemon', async ctx => {
    const id = 1 + Math.floor(Math.random() * 493), sp = await json(`https://pokeapi.co/api/v2/pokemon-species/${id}`), name = sp.name.replace(/-/g, ' ')
    const art = await buf(`https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/other/official-artwork/${id}.png`)
    const base = await sharp(art).resize(560, 560, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } }).ensureAlpha().png().toBuffer()
    const { data, info } = await sharp(base).raw().toBuffer({ resolveWithObject: true }); for (let i = 0; i < data.length; i += 4) { data[i] = 20; data[i + 1] = 30; data[i + 2] = 70 }
    const bg = Buffer.from(`<svg width="700" height="700" xmlns="http://www.w3.org/2000/svg"><defs><radialGradient id="g"><stop offset="0" stop-color="#ffe066"/><stop offset=".6" stop-color="#ff9f1c"/><stop offset="1" stop-color="#2b59c3"/></radialGradient></defs><rect width="700" height="700" fill="url(#g)"/>${Array.from({ length: 24 }, (_, i) => `<path d="M350 350 L${350 + 600 * Math.cos(i * Math.PI / 12)} ${350 + 600 * Math.sin(i * Math.PI / 12)} L${350 + 600 * Math.cos((i + 0.5) * Math.PI / 12)} ${350 + 600 * Math.sin((i + 0.5) * Math.PI / 12)}Z" fill="#fff" opacity=".18"/>`).join('')}</svg>`)
    const sil = await sharp(data, { raw: info }).png().toBuffer(), mk = async top => sharp(bg).composite([{ input: top, left: 70, top: 70 }]).jpeg({ quality: 90 }).toBuffer()
    await ask(ctx, { ans: [name, sp.name], show: name.replace(/\b\w/g, m => m.toUpperCase()) + ` (#${id})`, pts: 12, after: async x => x.reply.image(await mk(base), '✨ ' + name.replace(/\b\w/g, m => m.toUpperCase())) }, async () => ctx.reply.image(await mk(sil), '❓ *Quem é esse Pokémon?*\n_responda no chat · /pista · /pular_'))
  }, { heavy: true })
  // ---- musica (previas da Deezer)
  let HITS = null
  const hits = async () => { if (HITS && Date.now() - HITS.at < 6 * 3600e3) return HITS.l; let l = []; try { const p = (await json('https://api.deezer.com/search/playlist?q=top%20brasil&limit=10')).data?.find(x => /^top brasil$/i.test(x.title.trim())); if (p) l = (await json(`https://api.deezer.com/playlist/${p.id}/tracks?limit=100`)).data || [] } catch {} if (l.length < 20) l = (await json('https://api.deezer.com/chart/0/tracks?limit=100')).data; l = l.filter(t => t.preview); HITS = { at: Date.now(), l }; return l }
  const clip = async t => voice(await buf(t.preview), 'mp3', 'afade=t=in:d=0.5,afade=t=out:st=13:d=2', ['-ss', '6'], 15)
  add(['trechomusica', 'nomedamusica', 'acerteamusica'], cat, 'Toca um trecho de um hit: qual é o nome da música?', '/trechomusica', async ctx => {
    const t = pick(await hits()), title = t.title_short || t.title, a = await clip(t)
    await ask(ctx, { ans: [title], show: `${title} – ${t.artist.name}`, pts: 15, limit: 90, check: g => near(g, title) || (clean(g).length >= 5 && clean(title).includes(clean(g))) }, async () => { await ctx.reply.audio(a); await ctx.reply.text('🎵 *Qual é o nome dessa música?*\n_responda no chat · /pista · /pular_') })
  }, { heavy: true })
  add(['quizartista', 'quemcanta2', 'adivinheocantor'], cat, 'Toca um trecho: quem canta?', '/quizartista', async ctx => {
    const t = pick(await hits()), a = await clip(t), names = [t.artist.name, ...(t.contributors || []).map(x => x.name)]
    await ask(ctx, { ans: names, show: `${t.artist.name} – ${t.title_short || t.title}`, hintOf: t.artist.name, pts: 12, limit: 90, check: g => names.some(n => near(g, n) || (clean(g).length >= 4 && clean(n).split(' ').includes(clean(g)))) }, async () => { await ctx.reply.audio(a); await ctx.reply.text('🎤 *Quem canta essa?*') })
  }, { heavy: true })

  // ---------------------------------------------------------------- quizzes por tema (IA, com reserva)
  const aiQuiz = async (ctx, tema, nivel) => {
    const past = (recent.get(ctx.chatKey + tema) || []).slice(-15)
    const sys = 'Você cria perguntas de quiz em português do Brasil. Responda SOMENTE JSON: {"p":"pergunta","o":["certa","errada","errada","errada"],"e":"curiosidade curta sobre a resposta"}. A PRIMEIRA opção é a correta. Fatos verificáveis, sem ambiguidade, opções curtas (até 6 palavras).'
    const u = `Tema: ${TEMAS[tema]}. Nível: ${nivel}. Pergunta nova e variada.${past.length ? ' Não repita: ' + past.join(' | ') : ''}`
    try {
      const st = c.studio, raw = st.dsKey?.() ? await st.ds([{ role: 'system', content: sys }, { role: 'user', content: u }], 40_000, { response_format: { type: 'json_object' }, max_tokens: 2000, temperature: 1.1 }).catch(() => st.textRaw(c.ai, sys, u)) : await st.textRaw(c.ai, sys, u)
      const j = jsonOf(raw); if (!j.p || j.o?.length !== 4) throw new Error('quiz invalido'); return [j.p, j.o.map(String), 0, j.e]
    } catch (e) { c.log?.warn('quiz IA: ' + e.message); return [...pick(BANCO[tema] || BANCO.geral), null] }
  }
  const temaQuiz = (names, tema, emoji) => add(names, cat, `Quiz de ${TEMAS[tema].split(' (')[0].toLowerCase()} com 4 alternativas (fácil, médio ou difícil). Perguntas sempre novas.`, `/${names[0]}  ·  /${names[0]} dificil`, async (ctx, a) => {
    const nivel = /dif/i.test(a) ? 'difícil' : /fac/i.test(a) ? 'fácil' : 'médio', [p, o, k, e] = await aiQuiz(ctx, tema, nivel); seen(ctx.chatKey + tema, p)
    const q = mc(`${emoji} *${p}*`, o, k, e ? '💡 ' + e : ''); await ask(ctx, { ...q, pts: nivel === 'difícil' ? 15 : nivel === 'fácil' ? 6 : 10, limit: 60 }, () => ctx.reply.text(q.text + '\n\n_responda A, B, C ou D_'))
  }, { ai: true })
  temaQuiz(['quizgeral', 'perguntas', 'conhecimentos'], 'geral', '🧠')
  temaQuiz(['quizhistoria', 'historiaquiz'], 'historia', '🏛️')
  temaQuiz(['quizciencia', 'cienciaquiz'], 'ciencia', '🔬')
  temaQuiz(['quizgeografia', 'geografiaquiz'], 'geografia', '🗺️')
  temaQuiz(['quizfutebol', 'futebolquiz'], 'futebol', '⚽')
  temaQuiz(['quizcinema', 'quizfilmes', 'quizseries'], 'cinema', '🎬')
  temaQuiz(['quizbiblia', 'bibliaquiz'], 'biblia', '📖')
  temaQuiz(['quizgames', 'quizvideogame'], 'games', '🎮')
  temaQuiz(['quizportugues', 'portuguesquiz', 'gramatica'], 'portugues', '✍️')
  temaQuiz(['quizmusical', 'musicaquiz'], 'musica', '🎼')
  temaQuiz(['quizanimais', 'animaisquiz', 'bichos'], 'animais', '🐾')
  const QUICK = ['quizcapital', 'quizbandeira', 'quizemoji', 'quizmatematica', 'anagrama', 'quizsigla', 'quizproverbio', 'oqueeoquee', 'quizingles', 'quizquimica', 'verdadeirooufalso', 'quizestado', 'quizddd']
  add(['quizrelampago', 'quizaleatorio', 'quizsurpresa'], cat, 'Um quiz surpresa de qualquer tipo!', '/quizrelampago', async (ctx, a) => { const n = pick(QUICK); await ctx.reply.text('⚡ *QUIZ RELÂMPAGO!*'); await c.find(n).run(ctx, a) })

  // ---------------------------------------------------------------- jogos de turno
  // rodadas de turno sobrevivem a reinicio do servidor (salvas no banco; a mensagem ao vivo e recriada na proxima jogada)
  const KINDS = () => ({ termo: [termoTurn, termoBoard], num: [numTurn, numBoard], velha: [velhaTurn, velhaBoard], cod: [codTurn, codBoard], bj: [bjTurn, bjShow] })
  const persist = () => { const o = {}; for (const [k, r] of rounds) if (r.kind && KINDS()[r.kind]) { const { h, timer, tick, onText, board, ...d } = r; o[k] = d } c.db.d.gameRounds = o; save() }
  const game = (ctx, g) => { const old = rounds.get(ctx.chatKey); if (old?.timer) clearTimeout(old.timer); rounds.set(ctx.chatKey, { at: Date.now(), ttl: 30 * 60e3, ...g }); persist(); return rounds.get(ctx.chatKey) }
  const cur = (ctx, kind) => { const r = rounds.get(ctx.chatKey); return r?.kind === kind ? r : null }
  const end = ctx => { rounds.delete(ctx.chatKey); persist() }
  setTimeout(() => { try { const K = KINDS(); for (const [k, d] of Object.entries(c.db.d.gameRounds || {})) { if (!K[d.kind] || Date.now() - d.at > (d.ttl || 30 * 60e3) || rounds.has(k)) continue; rounds.set(k, { ...d, onText: K[d.kind][0], board: K[d.kind][1], h: null }) } } catch (e) { c.log?.warn('restaurar jogos: ' + e.message) } }, 0)

  // TERMO (palavra de 5 letras) – um tabuleiro so, que se atualiza a cada palpite, com teclado
  const KB = ['qwertyuiop', 'asdfghjkl', 'zxcvbnm']
  const termoScore = (g, w) => { const res = Array(5).fill('⬛'), left = [...w]; [...g].forEach((ch, i) => { if (ch === w[i]) { res[i] = '🟩'; left[i] = null } }); [...g].forEach((ch, i) => { if (res[i] !== '🟩') { const k = left.indexOf(ch); if (k >= 0) { res[i] = '🟨'; left[k] = null } } }); return res }
  const termoBoard = (r, reveal = 5) => {
    const rows = r.rows.map((x, i) => { const n = i === r.rows.length - 1 ? reveal : 5; return x.res.map((e, k) => k < n ? e : '🔄').join('') + '   ' + x.g.toUpperCase().split('').map((ch, k) => k < n ? ch : '·').join(' ') })
    while (rows.length < 6) rows.push('⬜⬜⬜⬜⬜')
    const st = {}; for (const x of r.rows) [...x.g].forEach((ch, k) => { const v = x.res[k] === '🟩' ? 3 : x.res[k] === '🟨' ? 2 : 1; st[ch] = Math.max(st[ch] || 0, v) })
    const kb = KB.map(l => [...l].map(ch => { const v = st[ch], U = ch.toUpperCase(); return v === 3 ? `*${U}*✅` : v === 2 ? `*${U}*🟡` : v === 1 ? `~${U}~` : U }).join(' ')).join(NL)
    return `🔤 *TERMO*  ${r.rows.length}/6\n\n${rows.join(NL)}\n\n${kb}${r.last ? `\n\n🗣️ ${r.last}` : ''}`
  }
  const termoTurn = async (ctx, t, explicit) => {
    const r = cur(ctx, 'termo'), g = clean(t).replace(/ /g, ''); if (!r) return false
    if (g.length !== 5 || !/^[a-z]+$/.test(g) || new Set(g).size < 2 || !/[aeiouy]/.test(g)) { if (explicit) await ctx.reply.text('✋ Mande uma palavra de *5 letras*.'); return explicit }
    if (r.rows.some(x => x.g === g)) { r.last = `${g.toUpperCase()} já foi tentada!`; await r.h.update(termoBoard(r)); return true }
    const res = termoScore(g, r.w); r.rows.push({ g, res }); r.at = Date.now(); r.last = `${ctx.name || 'Alguém'} chutou *${g.toUpperCase()}*`
    for (const n of [1, 3]) r.h.update(termoBoard(r, n)) // revela letra por letra
    if (g === r.w) { end(ctx); const pts = 5 + (7 - r.rows.length) * 5, p = award(ctx, pts); r.last = `🎉 *${ctx.name || 'Você'} acertou em ${r.rows.length}/6!* +${pts} pts (🪙 ${p.coins})`; await r.h.update(termoBoard(r)); await ctx.reply.text(`🟩🟩🟩🟩🟩 *${r.w.toUpperCase()}*!\n🎉 ${ctx.name || 'Você'} venceu o Termo! +${pts} pts`); return true }
    if (r.rows.length >= 6) { end(ctx); r.last = `😵 Acabaram as tentativas! Era *${r.w.toUpperCase()}*`; await r.h.update(termoBoard(r)); return true }
    await r.h.update(termoBoard(r)); return true
  }
  add(['termo', 'wordle', 'palavradodia'], cat, 'Adivinhe a palavra de 5 letras em 6 tentativas. O tabuleiro se atualiza sozinho: 🟩 lugar certo, 🟨 lugar errado, teclado mostra as letras usadas.', '/termo', async (ctx, a) => {
    const r0 = cur(ctx, 'termo'); if (r0 && a) return termoTurn(ctx, a, true)
    const r = game(ctx, { kind: 'termo', w: pick(TERMO), rows: [], onText: termoTurn, board: termoBoard }); r.show = r.w.toUpperCase(); r.last = 'Digite uma palavra de 5 letras no chat (sem acento)'
    r.h = await live(ctx)(termoBoard(r))
  })
  // ADIVINHE O NUMERO – faixa que vai fechando
  const numBoard = r => { const L0 = r.lo, H0 = r.hi, w = 20, a = Math.floor((L0 - 1) / r.max * w), b = Math.ceil(H0 / r.max * w); return `🔢 *Número secreto* (1 a ${r.max.toLocaleString('pt-BR')})\n\n${'▱'.repeat(a)}${'▰'.repeat(Math.max(1, b - a))}${'▱'.repeat(Math.max(0, w - b))}\nEstá entre *${L0.toLocaleString('pt-BR')}* e *${H0.toLocaleString('pt-BR')}*\n\n${r.log.slice(-6).join(NL) || '_chute um número no chat_'}${r.last ? NL + NL + r.last : ''}` }
  const numTurn = async (cx, t, ex) => { if (!/^\s*\d+\s*$/.test(t)) { if (ex) await cx.reply.text('Mande só o número.'); return ex } const g = +t, r = cur(cx, 'num'); r.at = Date.now()
      if (g === r.n) { end(cx); const pts = Math.max(3, 20 - r.log.length * 2), p = award(cx, pts); r.lo = r.hi = g; r.log.push(`🎯 ${g} – ${cx.name || ''}`); r.last = `🎉 *${cx.name || 'Você'} acertou em ${r.log.length} chutes!* +${pts} pts · 🪙 ${p.coins}`; await r.h.update(numBoard(r)); await cx.reply.text(`🎯 *${g}!* ${cx.name || 'Você'} acertou! +${pts} pts`); return true }
      if (g < r.n) r.lo = Math.max(r.lo, g + 1); else r.hi = Math.min(r.hi, g - 1)
      r.log.push(`${g < r.n ? '📈' : '📉'} ${g} → é ${g < r.n ? '*maior*' : '*menor*'}  _(${cx.name || ''})_`); r.last = ''; await r.h.update(numBoard(r)); return true }
  add(['adivinhenumero', 'numerosecreto', 'chute'], cat, 'Pensei num número: chute no chat e a faixa vai fechando (maior/menor) na mesma mensagem.', '/adivinhenumero  ·  /adivinhenumero 1000', async (ctx, a) => {
    const max = Math.min(1e6, Math.max(10, +(a.match(/\d+/) || [100])[0])), n = 1 + Math.floor(Math.random() * max)
    const r = game(ctx, { kind: 'num', n, max, lo: 1, hi: max, log: [], show: String(n), board: numBoard, onText: numTurn })
    r.h = await live(ctx)(numBoard(r))
  })
  // JOGO DA VELHA contra o robo – o tabuleiro e uma mensagem so
  const LINES = [[0, 1, 2], [3, 4, 5], [6, 7, 8], [0, 3, 6], [1, 4, 7], [2, 5, 8], [0, 4, 8], [2, 4, 6]]
  const winner = b => { for (const [x, y, z] of LINES) if (b[x] && b[x] === b[y] && b[x] === b[z]) return b[x]; return b.every(Boolean) ? 'E' : null }
  const minimax = (b, me) => { const w = winner(b); if (w) return { s: w === 'O' ? 10 : w === 'X' ? -10 : 0 }; let best = { s: me === 'O' ? -99 : 99 }; for (let i = 0; i < 9; i++) if (!b[i]) { b[i] = me; const r = minimax(b, me === 'O' ? 'X' : 'O'); b[i] = null; if (me === 'O' ? r.s > best.s : r.s < best.s) best = { s: r.s, i } } return best }
  const vb = b => b.map((v, i) => v === 'X' ? '❌' : v === 'O' ? '⭕' : ['1️⃣', '2️⃣', '3️⃣', '4️⃣', '5️⃣', '6️⃣', '7️⃣', '8️⃣', '9️⃣'][i]).reduce((s, x, i) => s + x + (i % 3 === 2 ? NL : ''), '')
  const velhaBoard = r => `⭕❌ *Jogo da velha*${r.hard ? ' 😈 impossível' : ''}\n\n${vb(r.b)}\n${r.last || 'Sua vez! Mande o número da casa.'}`
  const velhaTurn = async (cx, t, ex) => { const r = cur(cx, 'velha'), i = +String(t).trim() - 1; if (!/^\s*[1-9]\s*$/.test(t)) { if (ex) await cx.reply.text('Mande um número de 1 a 9.'); return ex }
      if (r.b[i]) { r.last = '⛔ Essa casa já está ocupada!'; await r.h.update(velhaBoard(r)); return true }
      r.b[i] = 'X'; r.at = Date.now(); let w = winner(r.b)
      if (!w) { r.last = '🤖 Pensando...'; r.h.update(velhaBoard(r)); const free = r.b.map((v, k) => v ? -1 : k).filter(k => k >= 0), mv = r.hard || Math.random() < 0.55 ? minimax([...r.b], 'O').i : pick(free); r.b[mv] = 'O'; w = winner(r.b); r.last = `🤖 Joguei na casa ${mv + 1}. Sua vez!` }
      if (w) { end(cx); const pts = r.hard ? 50 : 15; if (w === 'X') { const p = award(cx, pts); r.last = `🎉 *${cx.name || 'Você'} venceu!* +${pts} pts · 🪙 ${p.coins}` } else r.last = w === 'O' ? '🤖 *Eu venci!* Revanche? /velha' : '🤝 *Deu velha!* (empate)' }
      await r.h.update(velhaBoard(r)); return true }
  add(['velha', 'jogodavelha', 'tictactoe'], cat, 'Jogo da velha contra o robô (fácil ou impossível). Mande o número da casa e o tabuleiro se atualiza.', '/velha  ·  /velha impossivel', async (ctx, a) => {
    const hard = /imposs|dific|hard/i.test(a), r0 = cur(ctx, 'velha'); if (r0 && /^\s*[1-9]\s*$/.test(a)) return r0.onText(ctx, a, true)
    const r = game(ctx, { kind: 'velha', b: Array(9).fill(null), hard, show: '', board: velhaBoard, onText: velhaTurn })
    r.h = await live(ctx)(velhaBoard(r))
  })
  // QUEBRE O CODIGO (mastermind)
  const codBoard = r => `🔐 *Código secreto*  ${r.rows.length}/10\n\n${r.rows.map(x => `${x.g.split('').join(' ')}   ${'🎯'.repeat(x.b)}${'⚪'.repeat(x.w)}${!x.b && !x.w ? '✖️' : ''}`).join(NL) || '_mande 4 dígitos diferentes, ex: 1234_'}\n${'▫️ ▫️ ▫️ ▫️\n'.repeat(Math.max(0, Math.min(3, 10 - r.rows.length)))}\n🎯 lugar certo · ⚪ existe em outro lugar${r.last ? NL + NL + r.last : ''}`
  const codTurn = async (cx, t, ex) => { const g = String(t).trim(); if (!/^\d{4}$/.test(g) || new Set(g).size !== 4) { if (ex) await cx.reply.text('Mande 4 dígitos *diferentes*. Ex: 1234'); return ex } const r = cur(cx, 'cod'); r.at = Date.now()
      const b = [...g].filter((d, i) => r.code[i] === d).length, w = [...g].filter(d => r.code.includes(d)).length - b; r.rows.push({ g, b, w }); r.last = `🗣️ ${cx.name || 'Alguém'} tentou ${g}`
      if (b === 4) { end(cx); const pts = Math.max(5, 35 - r.rows.length * 3), p = award(cx, pts); r.last = `🔓 *${cx.name || 'Você'} quebrou o código em ${r.rows.length}!* +${pts} pts · 🪙 ${p.coins}`; await r.h.update(codBoard(r)); await cx.reply.text(`🔓 Código *${r.code}* quebrado por ${cx.name || 'você'}!`); return true }
      if (r.rows.length >= 10) { end(cx); r.last = `🔒 Acabaram as tentativas! Era *${r.code}*` }
      await r.h.update(codBoard(r)); return true }
  add(['quebrecodigo', 'senhasecreta', 'mastermind'], cat, 'Descubra o código secreto de 4 dígitos diferentes em 10 tentativas. O painel se atualiza a cada palpite.', '/quebrecodigo', async ctx => {
    const code = shuffle([...'0123456789']).slice(0, 4).join('')
    const r = game(ctx, { kind: 'cod', code, rows: [], show: code, board: codBoard, onText: codTurn })
    r.h = await live(ctx)(codBoard(r))
  })
  // DIGITACAO
  add(['digitacao', 'digitar', 'velocidade'], cat, 'Quem digitar a frase primeiro (sem erros) ganha! O relógio corre na mensagem.', '/digitacao', async ctx => {
    const f = pick(FRASES), shown = f.split('').join('​') // invisivel: impede copiar e colar
    await ask(ctx, { ans: [f], show: f, pts: 10, limit: 60, check: g => clean(g) === clean(f), extra: '' }, () => ctx.reply.text(`⌨️ *Digite o mais rápido possível:*\n\n_${shown}_`))
    const r = rounds.get(ctx.chatKey); if (r) { const t0 = r.at, w = r.check; r.check = g => { const ok = w(g); if (ok) r.extra = `⏱️ ${((Date.now() - t0) / 1000).toFixed(1)} s · ${Math.round(clean(f).length / 5 / ((Date.now() - t0) / 60000))} palavras/min`; return ok } }
  })
  // BLACKJACK (21) – mesa ao vivo, o robo vira as cartas uma a uma
  const deck = () => shuffle(['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'].flatMap(v => ['♠️', '♥️', '♦️', '♣️'].map(s => v + s)))
  const total = h => { let t = 0, a = 0; for (const c0 of h) { const v = c0.replace(/[^\dAJQK]/g, ''); if (v === 'A') { a++; t += 11 } else t += /[JQK]/.test(v) ? 10 : +v } while (t > 21 && a--) t -= 10; return t }
  const bjShow = r => `🃏 *Blackjack* · aposta ${r.v} 🪙\n\n🤖 Robô: ${r.hide ? r.d[0] + ' 🂠' : r.d.join(' ') + ` = *${total(r.d)}*`}\n🙋 ${r.n}: ${r.p.join(' ')} = *${total(r.p)}*${total(r.p) > 21 ? ' 💥' : ''}\n\n${r.last || 'Digite *mais* (pedir carta) ou *parar*.'}`
  const bjEnd = async (ctx, r) => {
    end(ctx); r.hide = false; r.last = '🤖 Virando as cartas...'; r.h.update(bjShow(r))
    while (total(r.p) <= 21 && total(r.d) < 17) { r.d.push(r.k.pop()); r.h.update(bjShow(r)) }
    const p = total(r.p), d = total(r.d), pl = me(ctx), bj = p === 21 && r.p.length === 2, res = p > 21 ? -1 : d > 21 || p > d ? 1 : p === d ? 0 : -1, gain = res > 0 ? Math.round(r.v * (bj ? 1.5 : 1)) : res < 0 ? -r.v : 0
    pl.coins += gain; if (gain > 0) pl.wins++; save()
    r.last = `${res > 0 ? `🎉 *Ganhou +${gain} 🪙*${bj ? ' (BLACKJACK!)' : d > 21 ? ' (o robô estourou!)' : ''}` : res < 0 ? `💸 *Perdeu ${r.v} 🪙*${p > 21 ? ' (estourou!)' : ''}` : '🤝 *Empate* (aposta devolvida)'}\nSaldo: ${pl.coins} 🪙`
    await r.h.update(bjShow(r))
  }
  const bjTurn = async (ctx, t, ex) => {
    const r = cur(ctx, 'bj'), n = clean(t); if (!r) return false
    if ((ctx.phone || ctx.sender) !== r.who) return false
    if (/^(mais|carta|pedir|hit|m)$/.test(n)) { r.p.push(r.k.pop()); r.at = Date.now(); r.last = ''; if (total(r.p) >= 21) { await bjEnd(ctx, r); return true } await r.h.update(bjShow(r)); return true }
    if (/^(parar|para|stop|p|ficar)$/.test(n)) { await bjEnd(ctx, r); return true }
    if (ex) await ctx.reply.text('Responda *mais* ou *parar*.'); return ex
  }
  add(['blackjack', '21', 'vinteeum'], cat, 'Blackjack (21) contra o robô, valendo moedas. Responda "mais" ou "parar"; a mesa se atualiza na mesma mensagem.', '/blackjack 50', async (ctx, a) => {
    const r0 = cur(ctx, 'bj'); if (r0 && /mais|parar|carta|stop/i.test(a)) return bjTurn(ctx, a, true)
    const [, v] = bet(ctx, a, 20), k = deck(), r = game(ctx, { kind: 'bj', who: ctx.phone || ctx.sender, n: ctx.name || 'Você', v, k, p: [k.pop(), k.pop()], d: [k.pop(), k.pop()], hide: true, show: '', board: bjShow, onText: bjTurn })
    r.h = await live(ctx)(bjShow(r)); if (total(r.p) === 21) await bjEnd(ctx, r)
  })
  // CACA-NIQUEL e ROLETA (moedas) – animados
  add(['slot', 'cacaniquel', 'maquininha'], cat, 'Caça-níquel animado valendo moedas do jogo 🎰 (não é dinheiro de verdade).', '/slot 20', async (ctx, a) => {
    const [p, v] = bet(ctx, a, 10), W = [30, 25, 20, 12, 8, 4, 1], roll = () => { let x = Math.random() * 100; for (let i = 0; i < W.length; i++) if ((x -= W[i]) < 0) return i; return 0 }, r = [roll(), roll(), roll()]
    const mult = r[0] === r[1] && r[1] === r[2] ? [3, 4, 5, 8, 12, 25, 77][r[0]] : r[0] === r[1] || r[1] === r[2] || r[0] === r[2] ? 1.5 : 0, gain = Math.round(v * mult) - v
    p.coins += gain; save()
    const fr = stop => `🎰 *CAÇA-NÍQUEL* · ${v} 🪙\n\n┃ ${[0, 1, 2].map(i => i < stop ? SLOT[r[i]] : pick(SLOT)).join(' ┃ ')} ┃\n${stop < 3 ? '\n🔄 girando...' : ''}`
    const h = await live(ctx)(fr(0)); for (const s of [0, 1, 2]) h.update(fr(s) + ' '.repeat(s))
    await h.update(fr(3) + `\n${mult >= 3 ? `🎉🎉 *JACKPOT x${mult}!* +${gain} 🪙` : mult ? `✨ Par! +${gain} 🪙` : `💸 Perdeu ${v} 🪙`}\nSaldo: ${p.coins} 🪙\n_(moedas do jogo, sem valor real)_`)
  })
  add(['roletacassino', 'roleta2', 'apostar'], cat, 'Roleta animada valendo moedas: aposte em vermelho, preto, par, ímpar ou um número (0-36).', '/roletacassino 50 vermelho  ·  /roletacassino 10 17', async (ctx, a) => {
    const t = norm(a), [p, v] = bet(ctx, (t.match(/^\s*(\d+|tudo)/) || [, 10])[1] + '', 10), on = t.replace(/^\s*(\d+|tudo)\s*/, '').trim() || 'vermelho'
    const RED = [1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36], n = Math.floor(Math.random() * 37), colOf = x => x === 0 ? 'verde' : RED.includes(x) ? 'vermelho' : 'preto', col = colOf(n), dot = x => ({ verde: '🟢', vermelho: '🔴', preto: '⚫' })[colOf(x)]
    const num = /^\d+$/.test(on) ? +on : null, ok = num !== null ? num === n : /verm/.test(on) ? col === 'vermelho' : /pret/.test(on) ? col === 'preto' : /^par/.test(on) ? n && n % 2 === 0 : /impar/.test(on) ? n % 2 === 1 : null
    if (ok === null) throw E('Aposte em: *vermelho, preto, par, ímpar* ou um *número*. Ex: */roletacassino 50 vermelho*')
    const gain = ok ? v * (num !== null ? 35 : 1) : -v; p.coins += gain; save()
    const head = `🎡 *ROLETA* · ${v} 🪙 no *${on}*\n\n`, h = await live(ctx)(head + '🌀 girando...')
    for (let i = 0; i < 3; i++) { const x = Math.floor(Math.random() * 37); h.update(head + `${dot(x)} ${x}   🌀${'.'.repeat(i + 1)}`) }
    await h.update(head + `${dot(n)} Caiu no *${n}* (${col})\n\n${ok ? `🎉 Você ganhou +${gain} 🪙` : `💸 Perdeu ${v} 🪙`}\nSaldo: ${p.coins} 🪙`)
  })
  // ADEDONHA (stop)
  add(['adedonha', 'stop', 'listapalavras'], cat, 'Sorteia uma letra e as categorias do Stop/Adedonha. Valendo!', '/adedonha', async ctx => {
    const l = pick([...'ABCDEFGILMNOPRSTV']), cs = shuffle(ADEDONHA).slice(0, 6)
    await ctx.reply.text(`✋ *STOP / ADEDONHA*\n\n🔠 Letra: *${l}*\n\n${cs.map(x => `• ${x}: ______`).join(NL)}\n\n⏱️ Valendo 60 segundos! Quem terminar grita *STOP*!`)
  })
  // BINGO
  const bingos = new Map()
  const bingoCard = () => { const col = k => shuffle(Array.from({ length: 15 }, (_, i) => k * 15 + i + 1)).slice(0, 5); const g = [0, 1, 2, 3, 4].map(col); g[2][2] = 0; return g }
  const cardSvg = (g, drawn, nome) => { const S = 110, m = 40, H = 120; let s = ''; 'BINGO'.split('').forEach((ch, x) => { s += `<text x="${m + x * S + S / 2}" y="${H - 25}" font-size="70" font-weight="bold" text-anchor="middle" fill="#fff" font-family="${FONT}">${ch}</text>` })
    for (let x = 0; x < 5; x++) for (let y = 0; y < 5; y++) { const v = g[x][y], hit = !v || drawn.has(v); s += `<rect x="${m + x * S + 4}" y="${H + y * S + 4}" width="${S - 8}" height="${S - 8}" rx="14" fill="${hit ? '#ffd23f' : '#fff'}"/><text x="${m + x * S + S / 2}" y="${H + y * S + S * 0.66}" font-size="${v ? 50 : 34}" font-weight="bold" text-anchor="middle" fill="#1d2433" font-family="${FONT}">${v || '★'}</text>` }
    return `<svg width="${m * 2 + S * 5}" height="${H + S * 5 + 80}" xmlns="http://www.w3.org/2000/svg"><rect width="100%" height="100%" rx="30" fill="#5b2bd6"/>${s}<text x="${m}" y="${H + S * 5 + 50}" font-size="30" fill="#fff" font-family="${FONT}">🎟️ ${esc(nome).slice(0, 26)}</text></svg>` }
  const full = (g, d) => { const hit = (x, y) => !g[x][y] || d.has(g[x][y]); for (let i = 0; i < 5; i++) { if ([0, 1, 2, 3, 4].every(j => hit(i, j)) || [0, 1, 2, 3, 4].every(j => hit(j, i))) return true } return [0, 1, 2, 3, 4].every(i => hit(i, i)) || [0, 1, 2, 3, 4].every(i => hit(i, 4 - i)) }
  add(['bingo', 'cartela', 'sortearbingo'], cat, 'Bingo no grupo! /bingo cartela (cada um pega a sua), /bingo sortear (próxima pedra), /bingo novo.', '/bingo cartela  ·  /bingo sortear  ·  /bingo novo', async (ctx, a) => {
    let B = bingos.get(ctx.chatKey); if (!B || /novo|reiniciar/i.test(a)) { B = { cards: new Map(), drawn: new Set(), order: [], won: false }; bingos.set(ctx.chatKey, B); if (/novo|reiniciar/i.test(a)) return ctx.reply.text('🎱 *Novo bingo!* Cada um pega a sua */bingo cartela*, depois */bingo sortear*.') }
    const id = ctx.phone || ctx.sender || 'eu'
    if (/sort|pedra|proxim/i.test(a)) {
      if (B.won) return ctx.reply.text('🏁 Esse bingo já teve vencedor. */bingo novo* para outro.')
      if (B.order.length >= 75) return ctx.reply.text('Todas as pedras saíram!')
      let n; do n = 1 + Math.floor(Math.random() * 75); while (B.drawn.has(n)); B.drawn.add(n); B.order.push(n)
      const w = [...B.cards].filter(([, x]) => full(x.g, B.drawn)).map(([k, x]) => [k, x])
      const panel = extra => `🎱 *BINGO* · ${B.cards.size} cartela(s) · ${B.order.length}/75\n\n🔔 Última pedra: *${'BINGO'[Math.floor((n - 1) / 15)]}-${n}*\n\n${'BINGO'.split('').map((ch, k) => `*${ch}* ${[...B.drawn].filter(x => x > k * 15 && x <= k * 15 + 15).sort((x, y) => x - y).map(x => x === n ? `[${x}]` : x).join(' ') || '–'}`).join(NL)}${extra ? NL + NL + extra : NL + NL + '_/bingo sortear para a próxima_'}`
      const tease = shuffle(Array.from({ length: 75 }, (_, i) => i + 1).filter(x => !B.drawn.has(x))).slice(0, 2)
      if (!B.h) B.h = await live(ctx)(`🎱 *BINGO*\n\n🌀 Sorteando...`); for (const x of tease) B.h.update(`🎱 *BINGO*\n\n🌀 Sorteando... ${x}`)
      if (w.length) { B.won = true; for (const [k] of w) { const p = board(ctx.chatKey)[k]; if (p) { p.pts += 50; p.coins += 200; p.wins++ } } save(); await B.h.update(panel(`🎉🎉 *BINGO!* ${w.map(([, x]) => x.n).join(', ')} completou uma linha! (+50 pts, +200 🪙)`)); return ctx.reply.text(`🎉🎉 *BINGO!* ${w.map(([, x]) => x.n).join(', ')} ganhou!`) }
      return B.h.update(panel())
    }
    if (/minha|ver/i.test(a) && B.cards.get(id)) return ctx.reply.image(await sharp(Buffer.from(cardSvg(B.cards.get(id).g, B.drawn, B.cards.get(id).n))).jpeg({ quality: 90 }).toBuffer(), '🎟️ Sua cartela (amarelo = já saiu)')
    if (B.cards.get(id)) return ctx.reply.text('🎟️ Você já tem cartela. Veja com */bingo minha*.')
    me(ctx); const g = bingoCard(); B.cards.set(id, { g, n: ctx.name || id })
    await ctx.reply.image(await sharp(Buffer.from(cardSvg(g, B.drawn, ctx.name || 'Jogador'))).jpeg({ quality: 90 }).toBuffer(), `🎟️ Cartela de *${ctx.name || 'você'}*! (${B.cards.size} jogadores)\nQuando todos pegarem: */bingo sortear*`)
  })
  // MISTERIO (detetive, IA)
  const CASOS = [{ c: 'O bolo de aniversário da vovó sumiu da cozinha às 15h. A janela estava aberta e havia farelo no tapete da sala.', s: ['Rex, o cachorro, que estava preso no quintal', 'Tio Beto, que chegou às 16h', 'Lia, a neta, que estava jogando videogame na sala', 'O carteiro, que passou às 14h'], k: 2, e: 'O farelo estava no tapete da sala, onde Lia jogava. O cachorro estava preso, o tio chegou depois e o carteiro passou antes.' }, { c: 'Alguém comeu o último pedaço de pizza na geladeira do escritório durante a madrugada. A câmera mostra a luz da copa acesa às 3h.', s: ['A faxineira, que trabalha das 7h às 15h', 'O vigia noturno, de plantão das 22h às 6h', 'A chefe, que estava viajando', 'O estagiário, que saiu às 18h'], k: 1, e: 'Só o vigia noturno estava no prédio às 3h da manhã.' }]
  add(['misterio', 'detetive', 'quemfoi'], cat, 'Um caso de mistério curto: descubra o culpado entre 4 suspeitos!', '/misterio', async ctx => {
    let j = null
    try { const st = c.studio, sys = 'Crie um mini caso de detetive divertido e familiar (sem violência) em português do Brasil. Responda SOMENTE JSON: {"caso":"3-4 frases com pistas","suspeitos":["4 suspeitos com 1 detalhe cada"],"culpado":0,"explicacao":"1-2 frases"}. "culpado" é o índice (0-3). Deve ser possível deduzir pelas pistas.'; const raw = st.dsKey?.() ? await st.ds([{ role: 'system', content: sys }, { role: 'user', content: 'Caso novo e criativo.' }], 50_000, { response_format: { type: 'json_object' }, max_tokens: 2500, temperature: 1.1 }).catch(() => st.textRaw(c.ai, sys, 'Caso novo e criativo.')) : await st.textRaw(c.ai, sys, 'Caso novo e criativo.'); const x = jsonOf(raw); if (x.caso && x.suspeitos?.length === 4 && x.culpado >= 0 && x.culpado < 4) j = { c: x.caso, s: x.suspeitos, k: +x.culpado, e: x.explicacao } } catch (e) { c.log?.warn('misterio: ' + e.message) }
    j ||= pick(CASOS)
    const q = mc(`🕵️ *CASO MISTERIOSO*\n\n${j.c}\n\n*Quem é o culpado?*`, j.s, j.k, '🔎 ' + j.e)
    await ask(ctx, { ...q, pts: 15, limit: 180 }, () => ctx.reply.text(q.text + '\n\n_responda A, B, C ou D_'))
  }, { ai: true })

  // ---------------------------------------------------------------- menu dos jogos
  add(['jogos', 'games', 'brincadeiras'], cat, 'Lista todos os jogos e quizzes.', '/jogos', async ctx => ctx.reply.text(`🎮 *CENTRAL DE JOGOS*

🧠 *Quizzes* (responda direto no chat)
/quizbandeira · /quizcapital · /quizestado · /quizddd
/quizemoji · /quizpokemon · /trechomusica · /quizartista
/quizmatematica · /quiztabuada · /anagrama · /quizsigla
/quizproverbio · /oqueeoquee · /quizingles · /quizquimica
/vf (verdadeiro ou falso) · /quizano · /quizrelampago

📚 *Quiz por tema* (IA, sempre novas)
/quizgeral · /quizhistoria · /quizciencia · /quizgeografia
/quizfutebol · /quizcinema · /quizbiblia · /quizgames
/quizportugues · /quizmusical · /quizanimais

🎲 *Jogos*
/termo · /adivinhenumero · /velha · /quebrecodigo · /digitacao
/misterio · /adedonha · /bingo · /forca · /sudoku · /labirinto

🪙 *Moedas* (sem valor real)
/diaria · /saldo · /slot · /blackjack · /roletacassino

🏆 /ranking · 💡 /pista · 🏳️ /pular`))
}
