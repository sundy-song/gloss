/**
 * lib/terms.js — 从英文句子里挑出读到这里会停一下的词和搭配。
 *
 * 不收全大写缩写，不收句中连续大写的专名。常用词单凭后缀或字长不能入选。
 * 一段不够格就空着。搭配优先于单个生词。
 */
(function (root) {
  'use strict';

  const STOP = new Set([
    'the', 'a', 'an', 'and', 'or', 'but', 'if', 'then', 'than', 'that', 'this', 'these', 'those',
    'is', 'are', 'was', 'were', 'be', 'been', 'being', 'am', 'do', 'does', 'did', 'done',
    'have', 'has', 'had', 'will', 'would', 'can', 'could', 'should', 'may', 'might', 'must',
    'to', 'of', 'in', 'on', 'at', 'by', 'for', 'with', 'from', 'as', 'into', 'about', 'over',
    'it', 'its', 'they', 'them', 'their', 'we', 'our', 'you', 'your', 'he', 'she', 'his', 'her',
    'i', 'me', 'my', 'us', 'not', 'no', 'so', 'such', 'very', 'more', 'most', 'much', 'many',
    'some', 'any', 'all', 'each', 'every', 'both', 'either', 'neither', 'also', 'just', 'only',
    'there', 'here', 'when', 'where', 'why', 'how', 'what', 'which', 'who', 'whom', 'whose',
    'while', 'because', 'though', 'although', 'however', 'therefore', 'instead', 'still', 'yet',
    'one', 'two', 'three', 'first', 'second', 'next', 'last', 'other', 'another', 'same',
    'make', 'made', 'makes', 'get', 'gets', 'got', 'use', 'uses', 'used', 'using', 'see', 'seen',
    'like', 'want', 'need', 'needs', 'keep', 'keeps', 'take', 'takes', 'give', 'gives', 'put',
    'thing', 'things', 'way', 'ways', 'part', 'parts', 'time', 'times', 'people', 'work', 'works'
  ]);

  /**
   * 大约一千个英语词干。随仓库走，不联网。
   * 在表里的词不能单凭后缀或字长成为重点词。
   */
  const COMMON_SRC = (
    'able about above accept accepted access across act action activity actual actually add added ' +
    'address admit adult advance advantage advice affect afraid after again against age agency agent ' +
    'ago agree agreement ahead air allow almost alone along already always among amount analysis ' +
    'animal another answer any anyone anything appear appearance apply application approach appropriate ' +
    'area argue argument arm around arrive art article artist ask assume assumption at attack attempt ' +
    'attention attitude attorney audience author authority available average avoid away baby back ' +
    'bad bag ball bank bar base based basic basis be beat beautiful because become bed before begin ' +
    'behavior behind believe benefit best better between beyond big bill billion bit black blood blue ' +
    'board body book born both box boy break bring brother budget build building business busy but buy ' +
    'by call camera campaign can cancer candidate capital car card care career carry case catch cause ' +
    'cell center central century certain certainly chair challenge chance change character charge ' +
    'check child choice choose church citizen city civil claim class clear clearly close closely ' +
    'coach cold collection college color come commercial common communication community company compare ' +
    'comparison computer concern condition conference congress consider consideration consumer contain ' +
    'continue continued control cost could country couple course court cover create creation crime ' +
    'cultural culture cup current currently customer cut dark data daughter day dead deal death debate ' +
    'decade decide decision deep defense degree democrat democratic describe description design despite ' +
    'detail determine develop developed development die difference different difficult difficulty ' +
    'dinner direction director discover discuss discussion disease do doctor dog door down draw dream ' +
    'drive drop drug during each early east easy eat economic economy edge education effect effort ' +
    'eight either election else employee energy enjoy enough enter entire environment environmental ' +
    'especially establish even evening event ever every everybody everyone everything evidence exactly ' +
    'example executive exist expect expectation experience expert explain explanation eye face fact ' +
    'factor fail fall family far fast father fear federal feel feeling few field fight figure fill ' +
    'film final finally financial find fine finger finish fire firm first fish five floor fly focus ' +
    'follow food foot for force foreign forget form former forward four free friend from front full ' +
    'fund future game garden gas general generally generation get girl give glass go goal good ' +
    'government great green ground group grow growth guess gun guy hair half hand hang happen happy ' +
    'hard have he head health hear heart heat heavy help her here herself high him himself his ' +
    'history hit hold home hope hospital hot hotel hour house how however huge human hundred husband ' +
    'idea identify if image imagine impact important improve improved improvement in include including ' +
    'increase increased indeed indicate individual industry information inside instead institution ' +
    'interest interesting international interview into investment involve involved issue it item its ' +
    'itself job join just keep key kid kill kind kitchen know knowledge known land language large ' +
    'last late later laugh law lawyer lay lead leader learn least leave left leg less let letter ' +
    'level lie life light like likely line list listen little live local long look lose loss lot ' +
    'love low machine magazine main maintain major majority make man manage management manager many ' +
    'market marriage material matter may maybe me mean measure media medical meet meeting member ' +
    'memoryless mention message method middle might military million mind minute miss mission model ' +
    'modern moment money month more morning most mother mouth move movement movie much music must my ' +
    'myself name nation national natural nature near nearly necessary need network never new news ' +
    'newspaper next nice night no none nor north not note nothing notice now number occur of off ' +
    'offer office officer official often oil ok old on once one only onto open operation opportunity ' +
    'option or order organization other others our out outside over own owner page pain painting ' +
    'paper parent part participant particular particularly partner party pass past patient pattern ' +
    'pay peace people per perform performance perhaps period person personal phone physical pick ' +
    'picture piece place plan plant play player point police policy political politics poor popular ' +
    'population position positive possible power practice prepare present president pressure pretty ' +
    'prevent price private probably problem process produce product production professional professor ' +
    'program project property protect prove provide public pull purpose push put quality question ' +
    'quickly quite race radio raise range rate rather reach read ready real reality realize really ' +
    'reason receive recent recently recognize record red reduce reflect region relate relation ' +
    'relationship religious remain remember remove report represent republican require research ' +
    'resource respond response responsibility rest result return reveal rich right rise risk road ' +
    'rock role room rule run safe same save say scene school science scientist score sea season seat ' +
    'second section security see seek seem sell send senior sense series serious serve service set ' +
    'seven several sex sexual shake share she shoot short shot should shoulder show side sign ' +
    'significant similar simple simply since sing single sister sit site situation six size skill ' +
    'skin small smile so social society soldier some somebody someone something sometimes son song ' +
    'soon sort sound source south southern space speak special specific speech spend sport spring ' +
    'staff stage stand standard star start state statement station stay step still stock stop store ' +
    'story strategy street strong structure student study stuff style subject success successful such ' +
    'suddenly suffer suggest suggestion summer support sure surface system table take talk task tax ' +
    'teach teacher team technology television tell ten tend term test than thank that the their them ' +
    'themselves then theory there these they thing think third this those though thought thousand ' +
    'threat three through throughout throw thus time to today together too top total tough toward ' +
    'town trade traditional training travel treat treatment tree trial trip trouble true truth try ' +
    'turn tv two type under understand understanding unit until up upon us use usually value various ' +
    'very victim view violence visit voice vote wait walk wall want war watch water way we weapon ' +
    'wear week weight well west western what whatever when where whether which while white who ' +
    'whole whom whose why wide wife will win wind window wish with within without woman wonder word ' +
    'work worker working world worry would write writer writing wrong yard yeah year yes yet you ' +
    'young your yourself youth able about above accept according account achieve across act actually ' +
    'addition additional admit advance advantage advertise advice advise affair affect afford afraid ' +
    'afternoon afterwards agent agreement agriculture ahead aircraft airport alcohol allow almost ' +
    'alone along already although always among amount ancient anger angle announce annual another ' +
    'answer anxious any anybody anymore anyone anything anyway anywhere apart apartment apparent ' +
    'appeal appear apple application appoint appreciate approach appropriate approval approve area ' +
    'argue arise arm army around arrange arrival arrive art article artist aside ask asleep aspect ' +
    'assist associate assume athlete atmosphere attach attack attempt attend attention attitude ' +
    'attract audience author authority automatic available average avoid awake award aware away ' +
    'awful baby back background badly bag balance ball ban band bank bar barely barrier base baseball ' +
    'basic basis basket bath battle be beach bean bear beat beautiful because become bed bedroom ' +
    'beer before beg begin behave behavior behind being belief believe bell belong below belt bench ' +
    'bend beneath benefit beside besides best bet better between beyond bicycle big bike bill billion ' +
    'biology bird birth birthday bit bite bitter black blame blank blind block blood blow blue board ' +
    'boat body bomb bond bone book boot border born borrow boss both bother bottle bottom bound bowl ' +
    'box boy brain branch brand brave bread break breakfast breast breath brick bridge brief bright ' +
    'bring broad brother brown brush budget build building bunch burn bus business busy but butter ' +
    'button buy buyer by cabinet cake call calm camera camp campaign campus can cancel cancer ' +
    'candidate cap capable capital captain capture car card care career careful carefully carpet ' +
    'carry case cash cast cat catch category cause ceiling celebrate cell cent center central century ' +
    'ceremony certain certainly chain chair chairman challenge chamber chance change channel chapter ' +
    'character characteristic charge charity chart chase cheap check cheek cheese chemical chest ' +
    'chicken chief child childhood chip chocolate choice choose church cigarette circle circumstance ' +
    'citizen city civil claim class classic classroom clean clear clearly clerk click client climate ' +
    'climb clock close closely closet cloth clothes cloud club coach coal coast coat code coffee ' +
    'cold collar collect collection college color column combination combine come comfort comfortable ' +
    'command comment commercial commit common communicate communication community company compare ' +
    'comparison compete competition competitive complain complete completely complex computer ' +
    'concentrate concept concern concert conclude conclusion condition conduct conference confidence ' +
    'confirm conflict confuse congress connect connection conscious consequence conservative consider ' +
    'consist consistent constant construct construction consumer contact contain container content ' +
    'contest context continue continued contract contrast contribute contribution control convenient ' +
    'convention conversation convert convince cook cookie cooking cool copy core corn corner correct ' +
    'cost cotton could council count country county couple courage course court cousin cover cow ' +
    'crack craft crash crazy cream create creation creative creature credit crew crime criminal ' +
    'crisis critic critical criticism cross crowd crucial cry cultural culture cup curious current ' +
    'currently curtain curve custom customer cut cycle dad daily damage dance danger dangerous dare ' +
    'dark data date daughter dawn day dead deal dear death debate debt decade decide decision deck ' +
    'declare decline deep deeply defeat defend defense deficit define definitely definition degree ' +
    'delay deliver delivery demand democracy democrat democratic demonstrate denial dense deny ' +
    'department depend dependent depending depression depth describe description desert deserve design ' +
    'designer desire desk desperate despite destroy destruction detail detailed detect determine ' +
    'develop developed developer developing development device devote dialogue diamond die diet ' +
    'differ difference different differently difficult difficulty dig digital dimension dinner ' +
    'direct direction directly director dirt dirty disability disagree disappear disappoint disaster ' +
    'discipline discount discover discovery discuss discussion disease dish dismiss display distance ' +
    'distant distinct distinction distinguish distribute distribution district disturb divide ' +
    'division do doctor document documentation dog dollar domestic dominant dominate door double ' +
    'doubt down downtown dozen draft drag drama dramatic draw drawer dream dress drink drive driver ' +
    'drop drug dry due during dust duty each ear early earn earth ease easily east eastern easy eat ' +
    'economic economics economy edge edit edition editor educate education educational educator ' +
    'effect effective effectively efficiency efficient effort egg eight either elderly elect election ' +
    'electric electrical electricity element elevator eleven else elsewhere email embarrass embrace ' +
    'emerge emergency emotion emotional emphasis emphasize empire employ employee employer employment ' +
    'empty enable encounter encourage end ending enemy energy engage engine engineer engineering ' +
    'english enjoy enormous enough ensure enter enterprise entertainment entire entirely entrance ' +
    'entry envelope environment environmental episode equal equally equipment equivalent era error ' +
    'escape especially essay essential establish estate estimate ethics ethnic evaluate evaluation ' +
    'even evening event eventually ever every everybody everyday everyone everything everywhere ' +
    'evidence exact exactly exam examination examine example exceed excellent except exception ' +
    'exchange excite excited excitement exciting excuse executive exercise exist existence existing ' +
    'exit expand expansion expect expectation expense expensive experience experiment expert explain ' +
    'explanation explode explore explosion export expose exposure express expression extend extension ' +
    'extensive extent external extra extraordinary extreme extremely eye fabric face facility fact ' +
    'factor factory faculty fail failure fair fairly faith fall false familiar family famous fan ' +
    'fancy fantasy far farm farmer fashion fast fat fate father fault favor favorite fear feature ' +
    'federal fee feed feel feeling fellow female fence festival few fiber fiction field fifteen ' +
    'fifth fifty fight figure file fill film final finally finance financial find finding fine ' +
    'finger finish fire firm firmly first fish fishing fit fitness five fix flag flame flash flat ' +
    'flavor flee flesh flight float flood floor flour flow flower fly focus folk follow following ' +
    'food foot football for force foreign forest forever forget form formal formation former formula ' +
    'forth fortune forty forward found foundation four fourth frame framework free freedom freely ' +
    'freeze frequency frequent frequently fresh friend friendly friendship from front fruit frustrate ' +
    'fuel full fully fun function fund fundamental funeral funny furniture further furthermore future ' +
    'gain galaxy gallery game gang gap garage garden garlic gas gate gather gay gear gender gene ' +
    'general generally generate generation genetic gentleman gently genuine gesture get ghost giant ' +
    'gift girl girlfriend give given glad glance glass global glove go goal god gold golden golf ' +
    'good goodbye goods govern government governor grab grade gradually graduate grain grand ' +
    'grandfather grandmother grant grass grave gray great greatly green greet grey grocery ground ' +
    'group grow growing growth guarantee guard guess guest guidance guide guilty gun guy habit ' +
    'habitat hair half hall hand handful handle hang happen happy hard hardly harm hat hate have ' +
    'he head headache headline headquarters health healthy hear hearing heart heat heaven heavily ' +
    'heavy heel height hell hello help helpful her here heritage hero herself hey hi hide high ' +
    'highlight highly highway hill him himself hip hire his historian historic historical history ' +
    'hit hold hole holiday holy home homeless honest honey honor hope horizon horror horse hospital ' +
    'host hot hotel hour house household housing how however huge human humor hundred hungry hunt ' +
    'hunter hunting hurry hurt husband hypothesis ice idea ideal identification identify identity ' +
    'ideology if ignore ill illegal illness illustrate image imagination imagine immediate ' +
    'immediately immigrant immigration impact implement implication imply importance important ' +
    'impose impossible impress impression impressive improve improved improvement in incentive ' +
    'inch incident include including income incorporate increase increased increasingly incredible ' +
    'indeed independence independent index indicate indication individual industrial industry ' +
    'infant infection inflation influence inform informal information ingredient initial initially ' +
    'initiative injure injury inner innocent innovation input inquiry insect inside insight insist ' +
    'inspect inspiration inspire install instance instant instead institution institutional ' +
    'instruction instructor instrument insurance intellectual intelligence intend intense intensity ' +
    'intention interaction interest interested interesting interior internal international internet ' +
    'interpret interpretation interrupt interval interview into introduce introduction invasion ' +
    'invest investigate investigation investigator investment investor invite involve involved ' +
    'involvement iron island isolate issue it item its itself jacket jail jam jar jazz jeans jet ' +
    'jew jewelry job join joint joke journal journalist journey joy judge judgment juice jump ' +
    'junior jury just justice justify keep key kick kid kill killer killing kind king kiss kit ' +
    'kitchen knee knife knock know knowing knowledge known lab label labor laboratory lack lady ' +
    'lake land landscape language lap large largely laser last late later latter laugh launch law ' +
    'lawn lawsuit lawyer lay layer lead leader leadership leading leaf league lean learn learning ' +
    'least leather leave left leg legacy legal legend legislation legitimate lemon length less ' +
    'lesson let letter level liberal library license lid lie life lifestyle lifetime lift light ' +
    'lightly like likely likewise limitless line link lion lip list listen literally literary ' +
    'literature little live lively living load loan local locate location lock long longterm look ' +
    'loose lose loss lost lot lots loud love lovely lover low lower luck lucky lunch lung machine ' +
    'mad magazine mail main mainly maintain maintenance major majority make maker makeup male mall ' +
    'man manage management manager manner manufacturer manufacturing many map march margin mark ' +
    'market marketing marriage married marry mask mass massive master match material math matter ' +
    'maximum may maybe mayor me meal mean meaning meanwhile measure measurement meat mechanism ' +
    'media medical medication medicine medium meet meeting member membership mental mention menu ' +
    'mere merely mess message metal metaphor method metropolitan middle might mild military milk ' +
    'million mind mine mineral minimum minister minor minority minute miracle mirror miss missile ' +
    'mission mistake mix mixture mode model moderate modern modest mom moment money monitor month ' +
    'mood moon moral more moreover morning mortgage most mostly mother motion motivation motor ' +
    'mount mountain mouse mouth move movement movie much multiple murder muscle museum music musical ' +
    'musician must mutual my myself mystery myth naked name narrative narrow nation national native ' +
    'natural naturally nature navy near nearby nearly neat necessarily necessary neck need negative ' +
    'negotiate negotiation neighbor neighborhood neither nerve nervous net network never nevertheless ' +
    'new newly news newspaper next nice night nine nineteen ninety no nobody nod noise none ' +
    'nonetheless nonsense nor normal normally north northern nose not note nothing notice notion ' +
    'novel now nowhere nuclear number numerous nurse nut object objective obligation observation ' +
    'observe obtain obvious obviously occasion occasional occasionally occupation occupy occur ocean ' +
    'odd odds of off offense offensive offer office officer official often oh oil ok okay old ' +
    'olympic on once one ongoing onion online only onto open opening operate operating operation ' +
    'operator opinion opponent opportunity oppose opposite opposition option or orange order ordinary ' +
    'organ organic organization organize orientation origin original originally other others otherwise ' +
    'ought our ours ourselves out outcome outside oven over overall overcome overlook owe own owner ' +
    'ownership pace pack package page pain painful paint painter painting pair pale palm pan panel ' +
    'panic pants paper parent park parking part participant participate participation particular ' +
    'particularly partly partner partnership party pass passage passenger passion past patch path ' +
    'patient pattern pause pay payment peace peak peanut pear peasant peel peer pen penalty pencil ' +
    'people pepper per perceive percent percentage perception perfect perfectly perform performance ' +
    'perhaps period permanent permission permit person personal personality personally personnel ' +
    'perspective persuade pet phase phenomenon philosophy phone photo photograph photographer phrase ' +
    'physical physically physician physics piano pick picture pie piece pig pile pill pilot pine ' +
    'pink pipe pitch pizza place placement plain plan plane planet planning plant plastic plate ' +
    'platform play player please pleasure plenty plot plus pocket poem poet poetry point pole police ' +
    'policy political politically politician politics poll pollution pond pool poor pop popular ' +
    'population porch port portion portrait portray pose position positive possess possibility ' +
    'possible possibly post pot potato potential potentially pound pour poverty powder power powerful ' +
    'practical practically practice praise pray prayer precisely predict prefer preference pregnant ' +
    'preparation prepare presence present presentation preserve president presidential press pressure ' +
    'pretend pretty prevent previous previously price pride priest primarily primary prime principal ' +
    'principle print prior priority prison prisoner privacy private probably problem procedure proceed ' +
    'process produce producer product production profession professional professor profile profit ' +
    'program progress project prominent promise promote prompt proof proper properly property ' +
    'proportion proposal propose proposed prosecutor prospect protect protection protein protest ' +
    'proud prove provide provider province provision psychological psychologist psychology public ' +
    'publication publicity publish pull pump punch purchase pure purple purpose pursue push put ' +
    'qualify quality quarter quarterback question quick quickly quiet quietly quit quite quote race ' +
    'racial radical radio rail rain raise range rank rapid rapidly rare rarely rate rather rating ' +
    'ratio raw reach react reaction read reader readily reading ready real reality realize really ' +
    'reason reasonable recall receive recent recently recipe recognition recognize recommend ' +
    'recommendation record recording recover recovery recruit red reduce reduction refer reference ' +
    'reflect reflection reform refugee refuse regard regarding regardless regime region regional ' +
    'register regret regular regularly regulate regulation regulator reinforce reject relate related ' +
    'relation relationship relative relatively relax release relevant relief religion religious rely ' +
    'remain remaining remarkable remember remind remote removal remove repeat repeatedly replace ' +
    'reply report reporter represent representation representative republic republican reputation ' +
    'request require requirement research researcher resemble reservation resident resist resistance ' +
    'resolution resolve resort resource respect respond respondent response responsibility responsible ' +
    'rest restaurant restore restriction result retain retire retirement return reveal revenue review ' +
    'revolution rhythm rice rich rid ride ridiculous rifle right ring rise risk ritual rival river ' +
    'road rock role roll romantic roof room rootless rose rough roughly round route routine row rub ' +
    'rubber ruin rule run rural rush sad safe safety sake salad salary sale sales salt same sample ' +
    'sanction sand sandwich satellite satisfaction satisfy sauce save saving say scale scandal scared ' +
    'scenario scene schedule scheme scholar scholarship school science scientific scientist scope ' +
    'score scream screen script sea search season seat second secret secretary section sector secure ' +
    'security see seed seek seem seemingly segment seize select selection self sell senate senator ' +
    'send senior sense sensitive sentence separate sequence series serious seriously serve service ' +
    'session set setting settle settlement seven several severe sex sexual shade shadowless shake ' +
    'shall shame shape share sharp she shed sheep sheet shelf shell shelter shift shine ship shirt ' +
    'shock shoe shoot shooting shop shopping shore short shortly shot should shoulder shout show ' +
    'shower shrug shut sick side sigh sight sign signal significance significant significantly ' +
    'silence silent silver similar similarly simple simply simply sin since sing singer single sink ' +
    'sir sister sit site situation six size ski skill skin skirt sky slave sleep slice slide slight ' +
    'slightly slip slow slowly small smart smell smile smoke smooth snap snow so soap so called ' +
    'soccer social society sock soft software soil soldier solid solution solve some somebody somehow ' +
    'someone something sometime sometimes somewhat somewhere son song soon sophisticated sorry sort ' +
    'soul sound soup source south southern space spanish speak speaker special specialist species ' +
    'specific specifically speech speed spend spending sphere spirit spiritual split spokesman sport ' +
    'spot spread spring square squeeze stable staff stage stair stake stand standard standing star ' +
    'stare start state statement station statue status stay steady steal steel step stick still stir ' +
    'stock stomach stone stop storage store storm story straight strange stranger strategic strategy ' +
    'stream street strength strengthen stress stretch strict strike string strip stroke strong ' +
    'strongly structure struggle student studio study stuff stupid style subject submit subsequent ' +
    'substance substantial succeed success successful successfully such sudden suddenly suffer ' +
    'sufficient sugar suggest suggestion suit summer summit sun super supply support supporter ' +
    'suppose supposed sure surely surface surgery surprise surprised surprising surprisingly surround ' +
    'survey survival survive survivor suspect sustain swear sweep sweet swim swing switch symbol ' +
    'symptom system table tablespoon tactic tail take tale talent talk tall tank tap tape target ' +
    'task taste tax taxpayer tea teach teacher teaching team tear teaspoon technical technique ' +
    'technology teen teenager telephone telescope television tell temperature temporary ten tend ' +
    'tendency tennis tension tent term terms terrible territory terror terrorism terrorist test ' +
    'testify testimony testing text than thank thanks that the theater their theirs them theme ' +
    'themselves then theory therapy there therefore these they thick thin thing think thinking third ' +
    'thirty this thorough thoroughly those though thought thousand threat threaten three throat ' +
    'through throughout throw thus ticket tie tight till time tiny tip tire tired tissue title to ' +
    'tobacco today toe together tomato tomorrow tone tongue tonight too tool tooth top topic toss ' +
    'total totally touch tough tour tourist tournament toward towards tower town toy trace track ' +
    'trade tradition traditional traffic tragedy trail train training transfer transform transformation ' +
    'transition translate translation transport transportation trap trash travel treat treatment ' +
    'treaty tree tremendous trend trial tribe trick trip troop trouble truck true truly trust truth ' +
    'try tube tune tunnel turn tv twelve twenty twice twin two type typical typically ugly ultimate ' +
    'ultimately unable uncle under undergo understand understanding undertake unemployment unexpected ' +
    'unfair unfortunately uniform union unique unit unite united universal universe university unknown ' +
    'unless unlike unlikely until unusual up upon upper upset urban urge us use used useful user ' +
    'usual usually utility vacation valley valuable value variation variety various vary vast ' +
    'vegetable vehicle venture version versus very vessel veteran via victim victory video view ' +
    'viewer village violate violence violent virtually virtue virus visible vision visit visitor ' +
    'visual vital voice volume volunteer vote voter vs vulnerable wage wait wake walk wall wander ' +
    'want war warm warn warning wash waste watch water wave way we weak wealth wealthy weapon wear ' +
    'weather web wedding week weekend weekly weigh weight welcome welfare well west western wet what ' +
    'whatever wheel when whenever where whereas wherever whether which while whilst whisper white ' +
    'who whoever whole whom whose why wide widely widespread wife wild will willing win wind window ' +
    'wine wing winner winter wipe wire wisdom wise wish with withdraw within without witness woman ' +
    'wonder wonderful wood wooden word work worker working workout workplace works workshop world ' +
    'worried worry worth would wound wrap write writer writing written wrong yard yeah year yell ' +
    'yellow yes yesterday yet yield you young your yours yourself youth zone'
  );

  const NEVER_COMMON = [
    'memory', 'limit', 'shadow', 'root', 'observer', 'mutation', 'heuristic', 'asynchronous',
    'asynchronously', 'accessibility', 'comprehension', 'end', 'callback', 'collocation', 'fetch'
  ];
  const MUST_COMMON = [
    'documentation', 'information', 'development', 'experience', 'application', 'well', 'known',
    'read', 'only', 'improve', 'improves', 'improved', 'reader', 'readers', 'working', 'work'
  ];

  const COMMON = new Set();
  COMMON_SRC.split(/[^a-z]+/).forEach((word) => {
    if (word && word.length >= 2) COMMON.add(word);
  });
  NEVER_COMMON.forEach((word) => COMMON.delete(word));
  MUST_COMMON.forEach((word) => COMMON.add(word));
  STOP.forEach((word) => COMMON.add(word));

  const NAME_DENY = new Set(['openai', 'claude', 'chatgpt', 'ios', 'macos', 'gpt']);

  const CJK = /[\u3400-\u9fff\u3040-\u30ff\uac00-\ud7af]/;

  function clean(text) {
    return String(text || '')
      .replace(/\s+/g, ' ')
      .replace(/^[\s"'“”‘’(\[]+/, '')
      .replace(/[\s"'“”‘’.,;:!?)\]]+$/, '')
      .trim();
  }

  const WORD_RE = /[A-Za-z][A-Za-z'’-]*[A-Za-z]|[A-Za-z]/g;

  function words(text) {
    WORD_RE.lastIndex = 0;
    return String(text || '').match(WORD_RE) || [];
  }

  function wordSpans(text) {
    const src = String(text || '');
    const out = [];
    WORD_RE.lastIndex = 0;
    let match;
    while ((match = WORD_RE.exec(src))) out.push({ text: match[0], index: match.index });
    return out;
  }

  /** 句首、引号后、括号后的大写是句子开头，不是专名。 */
  function atSentenceStart(src, index) {
    let i = index - 1;
    while (i >= 0 && /[\s"'“”‘’(\[]/.test(src[i])) i -= 1;
    if (i < 0) return true;
    return /[.!?]/.test(src[i]);
  }

  function looksDerived(word) {
    return /(tion|sion|ment|ness|ity|ous|ive|ing|able|ible|ence|ance|ful|less|ism|logy|graphy)$/i.test(word);
  }

  /** 常见词的 s / es / ed / ing 变形也算常见，避免 stores、loaded 冒充生词。 */
  function isCommonToken(word) {
    const low = String(word || '').toLowerCase();
    if (!low) return true;
    if (NEVER_COMMON.indexOf(low) !== -1) return false;
    if (COMMON.has(low) || STOP.has(low)) return true;
    if (low.length >= 5 && low.endsWith('s') && !low.endsWith('ss') && COMMON.has(low.slice(0, -1))) return true;
    if (low.length >= 5 && low.endsWith('es') && COMMON.has(low.slice(0, -2))) return true;
    if (low.length >= 5 && low.endsWith('ed') && (COMMON.has(low.slice(0, -2)) || COMMON.has(low.slice(0, -1)))) return true;
    if (low.length >= 6 && low.endsWith('ing')) {
      const stem = low.slice(0, -3);
      if (COMMON.has(stem) || COMMON.has(stem + 'e')) return true;
    }
    return false;
  }

  function isContentWord(w) {
    const low = String(w || '').toLowerCase();
    if (low.length < 3) return false;
    if (STOP.has(low)) return false;
    return true;
  }

  /**
   * 只以大写出现、又不像普通派生词的，是句首专名。
   * shadow、memory 这类明确要留下的词不在此列。
   */
  function isBareName(token) {
    const raw = String(token || '');
    if (!/^[A-Z][a-z]+$/.test(raw)) return false;
    if (looksDerived(raw)) return false;
    const low = raw.toLowerCase();
    if (NEVER_COMMON.indexOf(low) !== -1) return false;
    return !isCommonToken(raw);
  }

  function isRareToken(token) {
    return !isCommonToken(token) && !isBareName(token);
  }

  function isAcronym(raw) {
    const t = String(raw || '').replace(/[.,;:!?]+$/g, '');
    if (!/^[A-Z][A-Z0-9]{1,6}(?:-[A-Z0-9]+)?$/.test(t)) return false;
    const core = t.replace(/[^A-Za-z0-9]/g, '');
    return core.length >= 2 && core.length <= 7;
  }

  function isInternalCap(raw) {
    const t = String(raw || '');
    if (/\s/.test(t)) return false;
    return /[a-z][A-Z]/.test(t) || /[A-Z][a-z]+[A-Z]/.test(t);
  }

  function isProperPhrase(raw) {
    const parts = String(raw || '').trim().split(/\s+/).filter(Boolean);
    if (parts.length < 2) return false;
    return parts.every((part) => /^[A-Z]/.test(part));
  }

  /** 一段少于大约 80 个词时最多 1 个，更长最多 2 个。 */
  function perParagraphLimit(text) {
    return words(text).length < 80 ? 1 : 2;
  }

  function keepHyphen(raw) {
    const parts = String(raw || '').toLowerCase().split('-').filter(Boolean);
    if (parts.length < 2 || parts.length > 3) return false;
    const rare = parts.filter((part) => part.length >= 2 && isRareToken(part));
    return rare.length * 2 >= parts.length;
  }

  /** 跨段补卡时用：2–3 个实词，至少一个不在常用词表，且不是专名。 */
  function keepPhrase(text) {
    const value = clean(text);
    if (!value || isAcronym(value) || isProperPhrase(value) || isInternalCap(value)) return false;
    const parts = words(value);
    if (parts.length < 2 || parts.length > 3) return false;
    if (parts.some((part) => NAME_DENY.has(part.toLowerCase()) || isAcronym(part) || isInternalCap(part) || isBareName(part))) return false;
    const content = parts.filter((part) => isContentWord(part));
    if (content.length < 2) return false;
    return content.some((part) => isRareToken(part));
  }

  /** 单个段落里挑候选。不够格就返回空数组，不拿缩写充数。 */
  function extractCandidates(text, opts) {
    const src = String(text || '');
    if (!src || src.length < 12) return [];
    if (CJK.test(src) && words(src).length < 4) return [];

    const limit = Math.max(0, opts && opts.limit != null ? Number(opts.limit) : perParagraphLimit(src));
    if (!limit) return [];

    const spans = wordSpans(src);
    const raw = spans.map((span) => span.text);
    const lowerForm = new Set();
    const proper = new Set();
    spans.forEach((span) => {
      const low = span.text.toLowerCase();
      if (/^[a-z]/.test(span.text)) lowerForm.add(low);
      if (isAcronym(span.text) || isInternalCap(span.text) || NAME_DENY.has(low)) proper.add(low);
    });
    spans.forEach((span) => {
      const low = span.text.toLowerCase();
      if (!/^[A-Z][a-z]+$/.test(span.text) || lowerForm.has(low)) return;
      // 只在句中才把「仅以大写出现」当成专名。句首的 Working memory 仍是搭配。
      if (atSentenceStart(src, span.index)) return;
      proper.add(low);
    });

    const found = new Map();
    const push = (surface, kind, score) => {
      const value = clean(surface);
      if (!value || value.length < 2 || value.length > 42) return;
      if (isAcronym(value) || isProperPhrase(value) || isInternalCap(value)) return;
      const parts = words(value);
      if (!parts.length) return;
      if (parts.some((part) => NAME_DENY.has(part.toLowerCase()))) return;
      if (kind === 'word') {
        const low = parts[0].toLowerCase();
        if (parts.length !== 1) return;
        if (proper.has(low) || !isRareToken(parts[0]) || isAcronym(parts[0])) return;
        if (parts[0].length < 4) return;
      } else if (kind === 'collocation') {
        if (!keepPhrase(value)) return;
      } else if (kind === 'compound') {
        if (!keepHyphen(value)) return;
      }
      const key = value.toLowerCase();
      const prev = found.get(key);
      if (prev) {
        if (score > prev.score) {
          prev.score = score;
          prev.text = value;
        }
        if (kind === 'collocation') prev.kind = 'collocation';
        return;
      }
      found.set(key, { text: value, kind, score });
    };

    (src.match(/\b[A-Za-z]{2,}(?:-[A-Za-z]{2,}){1,2}\b/g) || []).forEach((token) => {
      push(token, 'compound', 36);
    });

    for (let n = 2; n <= 3; n += 1) {
      for (let i = 0; i + n <= raw.length; i += 1) {
        const gram = raw.slice(i, i + n);
        if (gram.some((token) => !isContentWord(token))) continue;
        if (gram.some((token) => proper.has(token.toLowerCase()) || isAcronym(token) || isInternalCap(token) || isBareName(token))) continue;
        const surface = gram.join(' ');
        if (isProperPhrase(surface)) continue;
        if (!gram.some((token) => isRareToken(token))) continue;
        let score = 48;
        if (n === 2 && /(?:al|ive|ous|ic|ary|ular|ent|ant|able|ible|ing)$/i.test(gram[0]) && gram[0].length >= 5) {
          score = 60;
        }
        push(surface, 'collocation', score);
      }
    }

    const repeats = new Map();
    for (let i = 0; i < raw.length - 1; i += 1) {
      if (!isContentWord(raw[i]) || !isContentWord(raw[i + 1])) continue;
      const key = raw[i].toLowerCase() + ' ' + raw[i + 1].toLowerCase();
      repeats.set(key, (repeats.get(key) || 0) + 1);
    }
    repeats.forEach((count, key) => {
      if (count < 2) return;
      const prev = found.get(key);
      if (prev) prev.score += 8 + count;
    });

    raw.forEach((token) => push(token, 'word', 24));

    return Array.from(found.values())
      .sort((a, b) => b.score - a.score || a.text.length - b.text.length)
      .slice(0, limit)
      .map(({ text: value, kind }) => ({ text: value, kind }));
  }

  /** 全页重复出现的 2–3 词搭配。优先留下非专名的写法。 */
  function collocations(texts, opts) {
    const limit = Math.max(1, (opts && opts.limit) || 12);
    const minCount = (opts && opts.minCount) || 2;
    const counts = new Map();
    (texts || []).forEach((text) => {
      const raw = words(text);
      const ws = raw.map((w) => w.toLowerCase());
      for (let n = 2; n <= 3; n += 1) {
        for (let i = 0; i + n <= ws.length; i += 1) {
          const gram = ws.slice(i, i + n);
          if (!isContentWord(gram[0]) || !isContentWord(gram[n - 1])) continue;
          if (gram.some((w) => !isContentWord(w))) continue;
          const key = gram.join(' ');
          const surface = raw.slice(i, i + n).join(' ');
          const item = counts.get(key);
          if (item) {
            item.count += 1;
            if (isProperPhrase(item.text) && !isProperPhrase(surface)) item.text = surface;
          } else {
            counts.set(key, { count: 1, text: surface });
          }
        }
      }
    });
    return Array.from(counts.values())
      .filter((item) => item.count >= minCount)
      .sort((a, b) => b.count - a.count || a.text.length - b.text.length)
      .slice(0, limit)
      .map((item) => ({ text: item.text, count: item.count }));
  }

  const api = {
    extractCandidates,
    collocations,
    keepPhrase,
    perParagraphLimit,
    STOP,
    COMMON,
    COMMON_COUNT: COMMON.size,
    PAGE_TERM_BUDGET: 20,
    isContentWord
  };

  root.DSBTTerms = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
