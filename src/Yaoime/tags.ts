/* SPDX-License-Identifier: GPL-3.0-or-later */

import type { Option } from "@mana-app/types";

import { clean } from "../common/index.ts";

/** The site's own tag groups, in the order of its browse panel and under its headings. */
export const TAG_GROUPS: Option[] = [
  { id: "roles", title: "Seme & Uke" },
  { id: "relationship", title: "Relationship" },
  { id: "sexual", title: "Sexual Content" },
  { id: "omegaverse", title: "Omegaverse" },
  { id: "cast", title: "Characters & Looks" },
  { id: "setting", title: "Setting & Occupation" },
  { id: "fantasy", title: "Fantasy & Supernatural" },
  { id: "story", title: "Story & Themes" },
  { id: "format", title: "Format & Source" },
  { id: "other", title: "Other" },
];

/** Hidden from every listing whatever the settings say. The site takes tag names in lower case. */
export const ALWAYS_HIDDEN = ["shota", "shotacon", "loli", "lolicon", "underage"];

const NEVER_OFFERED =
  /\b(shota\w*|loli\w*|toddler\w*|underage\w*|minors?|child(ren)?|kids?|teen\w*|preteens?|grooming|age regression|school ?boys?)\b/;

/** Tags the site files by hand, ahead of its rules. */
const NAMED: [group: string, names: string][] = [
  [
    "omegaverse",
    "omegaverse|alpha x omega|alpha x alpha|dominant alpha|beta becomes omega|male pregnancy|mating cycles/in heat|pheromones|guideverse",
  ],
  [
    "relationship",
    "age gap|cohabitation|living together|roommates|neighbors|reunions|reencounter|reunited friends|polyamory|male harem|two sets of couples|multiple couples|social gap|contracts|one-night stand|breakups|cheating/infidelity|second chance|jealousy|denied feelings|suppressed feelings|unexpressed feelings|unexpected feeling/s|mutual attraction|rivals|ex-boyfriends|ex-classmates|ex-lovers|sex friends become lovers|sex friend/s|sex partners|sexually active couple|forced into a relationship|forced living arrangements|seduction|inexperienced in love|heartbreak|rejection|lack of communication|opposites attract|friendship|same-sex marriage|inseki",
  ],
  [
    "sexual",
    "nudity|dubious consent|non-consensual drugging|drugged|confinement|stockholm syndrome|sexual coercion|caught in the act|wet dreams|sex toys|bondage|bdsm|facial|tentacles|breastfeeding|lust|aphrodisiac|humiliation|fetishes|nipple play|man boob|anal orgasm|cock and ball torture|stuck in wall|body writing|latex|x-ray/cross-section view|stomach bulge|guro|fishnet stockings|object insertion|male lactation",
  ],
  [
    "cast",
    "twins|siblings|brothers|sisters|stepbrothers|femboy|trap|bishounen|perverts|playboys|drunk/s|otaku|foreigners|foreign|koreans|psychopaths|sadists|delinquents|bisexual|heterosexual|transgender|virgins|muscles|suits|crossdressing|cross-dressing|wanko|dilf|abused male lead|appearance different from personality|appearance different from actual age|big balls|thick eyebrows|bodysuits|tracksuits|shaved head|hairy body",
  ],
  [
    "setting",
    "work|workplace|work life|working adults|coworkers|salaryman|office|part-time job|debts|debt|rich family|politics|religion|military|music|band|music bands|musician|singers|models|artists|actors|acting|idols|fans|fanboys|showbiz|entertainment industry|celebrities|photography|photographers|writing|writers|novelist|otaku culture|social media|video games|baseball|food|food/gourmet|food and beverage|bars|gay bar|cafes|clubs|doctors|police|policeman|detectives|assassins|bodyguards|knights|princes|priests|teachers|students|classmates|transfer students|countryside|rural|urban|korea|south korea|ancient korea|korean bl|china|ancient china|japan|united states|america|medieval|historical|modern era|21st century|family|family life|childcare|parenthood|adoption|lgbt parents|divorced parents|pets|cats|dogs|animals|single parent|single father|all-boys school|coaches",
  ],
  [
    "fantasy",
    "non-human protagonists|nonhumans|special abilities|super powers|espers|esp|mages|magic|cultivation|wuxia|isekai|bl isekai|person in a strange world|transported into a novel|transmigration|reincarnation|past lives|past lives play a big role|demons|demon lord/king|gods|ghosts|spirits|curses|curse|exorcism|mythology|vampires|werewolves|werewolf|zombies|monsters|monster boys|cat boys|kemonomimi|beastman/men|anthropomorphic|anthropomorphism|animal characteristics|animal transformation|transformations|shapeshifting|shape-shifters|dragons|aliens|body swapping|memory manipulation|possession|game elements|experiments|body horror|swordplay|gender bending|supernatural|supernatural elements|sci fi|mysterious elements|dreams|slime",
  ],
  [
    "story",
    "misunderstandings|flashback/s|amnesia|memory loss|bullying|drama|comedy|comedic undertone|tragedy|angst|sadness|heartwarming|iyashikei|slice of life|psychological|coming of age|character growth|betrayal|revenge|secrets|secret identity|hidden identities|lies|manipulation|blackmail|crimes|murders|murderers|serial killers|attempted murder|death|orphans|suicides|attempted suicide|depression|anxiety|trauma|mental illness|post-traumatic stress disorder|illness|disability|disabilities|injuries|accidents|rehabilitation|medicines|drugs|alcohol|smoking|homophobia|discrimination|abuse|abuse of power|abusive family members|estranged family|family drama|kidnappings|captives|slavery|violence|gore|blood and gore|dark ambience|stalkers|obsession|insecurity|inferiority complex|low self-esteem|loneliness|fear of abandonment|guilt|torture|wars|survival|rescue|investigation|rumor/s|incest|false incest|brother complex|yuri|gl|coming out of the closet|personality changes|cute boys doing cute things|time skip|time progression|time travel|time manipulation|time rewind|pregnancy|gag humor",
  ],
  [
    "format",
    "full color|webtoons|long strip|webtoon/webcomic|black and white webtoon/webcomic|manhwa|manhua|oel|short story|one shot|anthology|collections|collection of stories|collection of inter-linked stories|episodic|drawings|elaborate art style|web novels|official english uncensored|uncensored version available|axed/cancelled/discontinued|hiatus|open ending|multiple povs|alternating pov|meta|multiple protagonists|time skip in final chapter/epilogue|3d art",
  ],
];

/** The site's rules, tried in order; what none matches is Other. */
const RULES: [group: string, rule: RegExp][] = [
  ["roles", /\b(seme|uke|seke)\b|size difference|height difference/],
  [
    "omegaverse",
    /\b(omegaverse|omegas?|alphas?|betas?|knotting|guideverse|pheromones?|rut)\b|dom\/sub-verse|in heat|mating cycle/,
  ],
  [
    "sexual",
    /\b(sex|sexual|sexually|intercourse|penetrat\w*|orgasms?|fellatio|blowjob|handjob|rimjob|anilingus|irrumatio|deepthroat|masturbat\w*|bondage|bdsm|sadis\w*|masochis\w*|sadomasochism|rape|molestation|exhibitionis\w*|voyeurs?|voyeurism|watersports|creampie|nakadashi|frottage|fingering|virgins?|virginity|prostitut\w*|threesome|doggy|missionary|erotic\w*|kinks?|fetish\w*|hentai|smut|bara|ahegao|bukkake|sumata|somnophilia|asphyxiation|choking|blindfolds?|lingeries?|urethral|hardcore|biting|hickeys|collars|coercion|psychosexual|aphrodisiacs?|nudity|nipples?|foreplay|ejaculation|semen|orgy|gangbang|dildos?|vibrators?|handcuffs|spanking)\b|mind break|human pets|role play/,
  ],
  [
    "relationship",
    /\b(lovers?|romance|romantic|couples?|relationships?|marriages?|married|crush(es)?|love|kiss(es|ing)?|friends?|friendship|dating|boyfriends?|partners?|pining|bromance|monogamous|polyamorous|soulmates?|exes|breakups?|divorced?|weddings?|engagements?|proposals?|jealous\w*|affection\w*|flirting|confessions?)\b|same age|childhood promise/,
  ],
  [
    "fantasy",
    /\b(fantasy|magic\w*|supernatural|demons?|gods?|goddess\w*|spirits?|monsters?|beasts?|beastmen|dragons?|nonhumans?|non-human|angels?|youkai|yokai|mermaids?|incubus|succubus|clones?|robots?|androids?|cyborgs?|witch\w*|wizards?|shamans?|devils?|wolf|wolves|furry|nekomimi|kemonomimi|psychic|superpowers?|xianxia|wuxia|cultivation|mytholog\w+|afterlife|reincarnat\w*|transmigrat\w*|isekai|immortal\w*|vampires?|zombies?|ghosts?|elves|fair(y|ies)|curses?|spells?|dungeons?|mmorpg|apocalyp\w*|futuristic|aliens?|espers?|telepath\w*|shapeshift\w*|werewol\w+|half-human|interspecies|exorcis\w+)\b|time loop|time travel|alternate universe|another world|book world|memory erasure|regain memory|mind reading|split personality|dissociative/,
  ],
  [
    "setting",
    /\b(school\w*|universit(y|ies)|colleges?|dormitor\w+|offices?|workplaces?|compan(y|ies)|royal\w*|nobility|aristocra\w*|yakuzas?|mafia|mobsters?|gangs?|gangsters?|ambience|historical|chaebol|ceos?|businessm\w+|shops?|stores?|cafes?|bars?|restaurants?|hotels?|inns?|clubs?|athletes?|artists?|editors?|bartenders?|veterinarians?|professors?|lawyers?|secretar\w+|managers?|reporters?|journalists?|scientists?|soldiers?|spies|thieves|criminals?|tutors?|hairstylists?|assistants?|housekeepers?|servants?|collectors?|hosts?|emperors?|kings?|dukes?|princes?|prisoners?|fugitives?|gamers?|models?|modeling|filming|cooking|chefs?|doctors?|nurses?|teachers?|students?|police\w*|detectives?|pilots?|drivers?|farmers?|priests?|monks?|knights?|samurai|ninjas?|assassins?|bodyguards?|mercenar\w+|idols?|singers?|musicians?|dancers?|actors?|writers?|novelists?|photographers?|designers?|engineers?|programmers?|hackers?|centur(y|ies)|europe\w*|america\w*|asia\w*|korea\w*|japan\w*|chin(a|ese)|thai\w*|islands?|coastal|snowscape|countryside|rural|urban|cit(y|ies)|towns?|villages?|palaces?|castles?|temples?|churches?|hospitals?|prisons?|forests?|mountains?|deserts?|parents?|father\w*|mother\w*|famil(y|ies)|babies|cousins?|siblings?|brothers?|sisters?|uncles?|grandparents?|orphanages?|houses?|apartments?|neighbou?rs?|military)\b|student council|class president/,
  ],
  [
    "format",
    /\b(adapted to|based on|webtoons?|webcomics?|manhwas?|manhuas?|mangas?|novels?|antholog\w+|one ?shots?|episodic|art style|povs?|long strip|serializ\w+|doujinshi|r15|r18|r19|censored|uncensored|hiatus|discontinued|cancell?ed|ongoing|completed|endings?|chapters?|volumes?|colou?r|artwork|illustrations?|mangaka|shoujo|shounen|seinen|josei)\b|black and white/,
  ],
  [
    "cast",
    /\b(male lead|protagonists?|characters?|cast|haired|hair|tsundere|kuudere|yandere|dandere|glasses|muscular|muscles|tall|short|slender|chubby|scars|tattoos|piercings|beauty mark|eyebags|penis|breasts|tanned|skin|adults?|boys?|men|man|males?|females?|women|woman|girls?|heterochromia|chibi|clothes|clothing|gakuran|uniforms?|hikikomori|fudanshi|fujoshi|brides?|grooms?|appearances?|personalit\w+|handsome|beautiful|cute|pretty|blind|deaf|mute|disabled|twins?|triplets?)\b/,
  ],
  [
    "story",
    /\b(past|trauma\w*|tragic|deaths?|dead|dying|suicid\w+|abus\w+|violen\w+|revenge|secrets?|myster\w+|drama\w*|comed\w+|angst|lgbt\w*|homosexual|gay|bisexual|feelings?|emotions?|storytelling|plots?|parody|slapstick|grief|regrets?|trust|self-harm|insomnia|breakdowns?|conspirac\w+|deception|disguises?|masks?|cosplay|undercover|espionage|intrigues?|fights?|guns?|weapons?|lifestyle|philosophy|punish\w+|bull(y|ies|ying)|runaways?|kidnap\w*|accidents?|cults?|gambling|travel\w*|journey|fate|framed|wholesome|memor\w+|dreams?|nightmares?|sadness|anger|fear|hope|despair|healing|recovery|redemption|forgiveness|betray\w+|loyalty|justice|freedom|survival|competition|rivalr\w+|training|growth|regression|identit\w+|illness\w*|sick\w*|depress\w+|anxiety|mental|disabilit\w+|addiction|homophobi\w+|discriminat\w+|politic\w+|religio\w+|war\w*|crimes?|murder\w*|thriller)\b|language barrier|class struggle|social \w+|hidden \w+|mistaken \w+/,
  ],
  [
    "sexual",
    /\b(cunnilingus|urination|mating press|anal|prostate|netorare|bestiality|squirting|erectile|hypersexualit\w+|estrus|chains?|gags?|brothels?|adultery|affairs?|cheating|hypnotism|hypnosis|brainwashing|sexualit\w+|pansexual|intersex|aromantic|asexual|libido|arousal|climax|moaning|panties|underwear|swimsuits?|maid outfits?|whips?|leashes|toys)\b/,
  ],
  ["omegaverse", /\b(imprint|heat|scent|bond(ing|ed)?|nesting)\b/],
  [
    "fantasy",
    /\b(transformations?|transformed|resurrection|rebirth|revival|kitsune|shinigami|occult|shamanism|godly|divine|holy|demonic|souls?|prophec\w+|dystopia\w*|utopia\w*|sci-?fi|systems?|experiments?|clans?|kingdoms?|eras?|hallucinations?|delusions?|beings?|creatures?|powers?|abilities|potions?|rituals?|summoning|portals?|dimensions?|swords?|swordplay|knights?|dragons?)\b|parallel world|game world|virtual world|grim reaper|another body|inherited power|human sacrifice/,
  ],
  [
    "setting",
    /\b(snakes?|birds?|tigers?|fox(es)?|rabbits?|horses?|bears?|lions?|fish|plants?|flowers?|judo|basketball|soccer|football|swimming|boxing|taekwondo|karate|kendo|tennis|volleyball|sports?|martial arts?|athletics|gymnastics|running|skating|surfing|climbing|pianos?|pianists?|violin|guitars?|instruments?|dancing|dance|arts?|painting|drawing|baking|sweets|makeovers|make-?up|fashion|gardening|masters?|colleagues|hunters?|butlers?|maids?|directors?|concubines|livestream\w*|streamers?|florists?|patissiers?|salesm\w+|scholars?|researchers?|workers?|heirs?|heiress|staff|employees|bosses|interns?|apprentices|summer|winter|spring|autumn|christmas|beach(es)?|mansions?|academ(y|ies)|churches|onsen|england|france|germany|italy|russia|india|brazil|joseon|dynast\w+|academy|campus|library|libraries|kitchens?|gardens?|rooftops?|trains?|airports?|hospitals?)\b|hot spring|online gaming|movie business|housekeeping/,
  ],
  [
    "format",
    /\b(4-?koma|achronological|awards?|award-nominated|parodic|recordings?|apps?|serials?|prequels?|sequels?|spin-?offs?|remakes?|reprints?|translations?|scanlations?)\b|multiple stories|fourth wall|short stories/,
  ],
  [
    "cast",
    /\b(freckles|eyepatch|body markings?|birthmarks?|dimples|moles?|beards?|moustaches?|introverts?|extroverts?|workaholics?|sociopaths?|villains?|heroes|hero|look-?alikes?|two-faced|facades?|stepsiblings?|ex-\w+|delinquents?|nerds?|geeks?|loners?|outcasts?|orphans?|homeless)\b/,
  ],
  [
    "relationship",
    /\b(longing|pursuing|courtship|reunited|separations?|distance|reconciliation|dependenc\w+|co-dependanc\w+|attachments?|possessive\w*|obsessi\w+|devotion|loyal\w*)\b/,
  ],
  [
    "story",
    /\b(hatred|hate|denial|corruption|impersonation|scandals?|inheritance|threats?|wishes|liars?|lies|destiny|comas?|harassment|symbolism|sacrifices?|teamwork|assaults?|missions?|cruelty|grudges|promises?|trapped|phobias?|avoidance|overwork|unemployment|atmosphere|horror|cannibalism|traffickings?|situations?|problems?|struggles?|abandonment|graduation|sponsorships?|money|debts?|poverty|wealth|riches|hiding|misunderstand\w+|forgiven\w*|apolog\w+|guilt|shame|pride|courage|loneliness|nostalgia|melanchol\w+|bittersweet|heartwarming|slice of life|adventure|action|epic|episodes?|events?|choices?|consequences|changes?|beginnings?|endings?|second chances?)\b/,
  ],
  [
    "sexual",
    /\b(69|big ass|egg laying|whipping|porn|cowgirl|bareback|lactation|body modification|pet ?play|restrained|gagged|foursome|armpits|ear licking|condoms?|footjob|defloration|sensitive body|cum|dry humping|leash(es)?|femdom|camboy|escorts?|peeping|feet|massages?|borderline h|censorship|kinky|nosebleeds|twincest|polygamy|infidelity|otokonoko|lewd|obscene|explicit|climax|thrust\w*|moans?)\b/,
  ],
  [
    "fantasy",
    /\b(alternate realit\w+|legends?|folklore|hybrids?|demi-humans?|werecats?|talking animals?|animal sidekick|sorcerers?|superheroe?s?|artificial intelligence|psychics?|doppelgangers?|horns|nameverse|hunterverse|special technique|futures?|human experimentation|mind control|cupid|anachronisms?|magical|mythical|otherworldly|paranormal|telekinesis|premonitions?|visions?|omens?)\b|seeing things other humans/,
  ],
  [
    "setting",
    /\b(churches?|space|shrines?|baker(y|ies)|bookstores?|ships?|housemates?|ballet|pharmacists?|grandfathers?|grandmothers?|nephews?|nieces?|oceans?|psychiatrists?|dentists?|cars?|agriculture|trips?|middle eastern|archery|in-laws|guardians?|horticulture|software \w+|cell phones?|generals?|empires?|prosecutors?|tokyo|cleaning|esports|janitors?|festivals?|landlord\w*|surgeons?|movies?|tv shows?|desserts?|sweet tooth|classical music|guitarists?|modelling|bookworms?|tribes?|technolog\w+|living alone|moving in|freeloaders?|new job|drop-?outs?|widows?|widowers?|princesses|eunuchs?|tyrants?|hitmans?|triads?|scams?|research|educational|games?|dolls?|costumes?|weddings?|hospitals?|clinics?|schools?|offices?)\b/,
  ],
  [
    "cast",
    /\b(geniuses?|ore-sama|ojou-sama|amputees?|survivors?|troublemakers?|agender|gyarus?|tomboys?|kimonos?|yukatas?|gentlem\w+|ladies|lady|antagonists?|protagonists?|rivals?|sidekicks?|strangers?|newcomers?|elders?|youngsters?|seniors?|juniors?)\b/,
  ],
  [
    "relationship",
    /\b(reverse harem|harems?|fiance\w*|remarriage|forced proximity|chance encounters?|afraid of commitment|role reversal|substitutes?|in-laws)\b/,
  ],
  [
    "format",
    /\b(extended flashbacks?|classic literature|partially colou?red|dialects?|western|noir|vtubers?|long timespan|plagiarism|achronological)\b/,
  ],
  [
    "story",
    /\b(emotionally \w+|denpa|imprisonment|loan shark|competitions?|weak to strong|on the run|real life facts|searching for someone|bad experiences|pandemics?|low alcohol tolerance|mixed blood|hostages?|abduction|massacres?|mind games|blood|prejudice|assassination \w+|suspense|mourning|ulterior motives|inner turmoil|miscommunication|lack of \w+|moral dilemmas?|atonement|racism|transphobia|eating disorders?|misfortune|bad luck|difficult childhood|set up|persistence|burnout|prosopagnosia|age progression)\b/,
  ],
];

/** A name as the site compares it; accents go too, as this runtime's `\b` stops at them. */
const plain = (name: string) => clean(name).toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");

const GROUP_OF = new Map(
  NAMED.flatMap(([group, names]) => names.split("|").map((name) => [name, group] as const)),
);

/** The group the site's panel files a tag under, or nothing for one the source doesn't offer. */
export function tagGroup(tag: string): string | undefined {
  const name = plain(tag);
  if (NEVER_OFFERED.test(name)) return undefined;
  return GROUP_OF.get(name) ?? RULES.find(([, rule]) => rule.test(name))?.[0] ?? "other";
}
