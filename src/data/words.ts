import type { LevelDef, WordEntry } from '../types'

const img = (name: string) => `/assets/words/${name}.webp`

/**
 * 四年级上册（Appendix 2 单元词汇表）110 个词条。
 * 短语按教材原样保留；cook 在 Unit 1 为动词、Unit 4 为名词，拆为两条。
 */
export const WORDS: WordEntry[] = [
  // ===== Unit 1 职业与家务（关卡 1-2）=====
  { id: 'pe', word: 'PE', meaning: '体育（课）', phonetic: '/ˌpiː ˈiː/', unit: 1, levelId: 1, category: '职业', emoji: '🏃', difficulty: 1, image: '/assets/words-gen/pe.webp' },
  { id: 'job', word: 'job', meaning: '工作；职业', phonetic: '/dʒɒb/', unit: 1, levelId: 1, category: '职业', emoji: '💼', difficulty: 1, image: '/assets/words-gen/job.webp' },
  { id: 'doctor', word: 'doctor', meaning: '医生', phonetic: '/ˈdɒktə(r)/', unit: 1, levelId: 1, category: '职业', emoji: '🩺', difficulty: 2, image: img('doctor') },
  { id: 'farmer', word: 'farmer', meaning: '农场主；农民', phonetic: '/ˈfɑːmə(r)/', unit: 1, levelId: 1, category: '职业', emoji: '👨‍🌾', difficulty: 2, image: img('farmer') },
  { id: 'nurse', word: 'nurse', meaning: '护士', phonetic: '/nɜːs/', unit: 1, levelId: 1, category: '职业', emoji: '👩‍⚕️', difficulty: 2, image: img('nurse') },
  { id: 'office-worker', word: 'office worker', meaning: '公司职员', phonetic: '/ˈɒfɪs ˈwɜːkə(r)/', unit: 1, levelId: 1, category: '职业', emoji: '🧑‍💼', difficulty: 4, image: img('office-worker') },
  { id: 'factory-worker', word: 'factory worker', meaning: '工厂工人', phonetic: '/ˈfæktri ˈwɜːkə(r)/', unit: 1, levelId: 1, category: '职业', emoji: '🏭', difficulty: 4, image: img('factory-worker') },
  { id: 'busy', word: 'busy', meaning: '忙碌的', phonetic: '/ˈbɪzi/', unit: 1, levelId: 1, category: '状态', emoji: '🐝', difficulty: 2, image: '/assets/words-gen/busy.webp' },
  { id: 'tired', word: 'tired', meaning: '疲倦的', phonetic: '/ˈtaɪəd/', unit: 1, levelId: 1, category: '状态', emoji: '😴', difficulty: 2, image: '/assets/words-gen/tired.webp' },
  { id: 'chore', word: 'chore', meaning: '家庭杂务', phonetic: '/tʃɔː(r)/', unit: 1, levelId: 1, category: '家务', emoji: '🧹', difficulty: 3, image: '/assets/words-gen/chore.webp' },

  { id: 'cook-verb', word: 'cook', meaning: '烹饪；煮', phonetic: '/kʊk/', unit: 1, levelId: 2, category: '家务', emoji: '🍳', difficulty: 1, image: img('cook') },
  { id: 'clean', word: 'clean', meaning: '打扫；干净的', phonetic: '/kliːn/', unit: 1, levelId: 2, category: '家务', emoji: '🧽', difficulty: 2, image: '/assets/words-gen/clean.webp' },
  { id: 'room', word: 'room', meaning: '房间', phonetic: '/ruːm/', unit: 1, levelId: 2, category: '家居', emoji: '🛏️', difficulty: 1, image: img('room') },
  { id: 'look-after', word: 'look after', meaning: '照顾', phonetic: '/lʊk ˈɑːftə(r)/', unit: 1, levelId: 2, category: '家务', emoji: '🤗', difficulty: 4, image: '/assets/words-gen/lookafter.webp' },
  { id: 'sweep', word: 'sweep', meaning: '扫', phonetic: '/swiːp/', unit: 1, levelId: 2, category: '家务', emoji: '🧹', difficulty: 3, image: img('sweep') },
  { id: 'floor', word: 'floor', meaning: '地板；地面', phonetic: '/flɔː(r)/', unit: 1, levelId: 2, category: '家居', emoji: '🟫', difficulty: 3, image: '/assets/words-gen/floor.webp' },
  { id: 'together', word: 'together', meaning: '在一起；共同', phonetic: '/təˈɡeðə(r)/', unit: 1, levelId: 2, category: '状态', emoji: '👫', difficulty: 4, image: '/assets/words-gen/together.webp' },
  { id: 'people', word: 'people', meaning: '人；人们', phonetic: '/ˈpiːpl/', unit: 1, levelId: 2, category: '人物', emoji: '👥', difficulty: 3, image: img('people') },
  { id: 'child', word: 'child', meaning: '儿童；小孩', phonetic: '/tʃaɪld/', unit: 1, levelId: 2, category: '人物', emoji: '🧒', difficulty: 3, image: img('child') },

  // ===== Unit 2 朋友与特征（关卡 3-4）=====
  { id: 'his', word: 'his', meaning: '他的', phonetic: '/hɪz/', unit: 2, levelId: 3, category: '特征', emoji: '👦', difficulty: 1, image: '/assets/words-gen/his.webp' },
  { id: 'strong', word: 'strong', meaning: '强壮的', phonetic: '/strɒŋ/', unit: 2, levelId: 3, category: '特征', emoji: '💪', difficulty: 3, image: '/assets/words-gen/strong.webp' },
  { id: 'hair', word: 'hair', meaning: '头发', phonetic: '/heə(r)/', unit: 2, levelId: 3, category: '特征', emoji: '💇', difficulty: 2, image: img('hair') },
  { id: 'kind', word: 'kind', meaning: '友好的', phonetic: '/kaɪnd/', unit: 2, levelId: 3, category: '特征', emoji: '🤝', difficulty: 2, image: '/assets/words-gen/kind.webp' },
  { id: 'quiet', word: 'quiet', meaning: '文静的', phonetic: '/ˈkwaɪət/', unit: 2, levelId: 3, category: '特征', emoji: '🤫', difficulty: 3, image: '/assets/words-gen/quiet.webp' },
  { id: 'best', word: 'best', meaning: '最好的', phonetic: '/best/', unit: 2, levelId: 3, category: '特征', emoji: '🏆', difficulty: 2, image: '/assets/words-gen/best.webp' },
  { id: 'read', word: 'read', meaning: '阅读', phonetic: '/riːd/', unit: 2, levelId: 3, category: '活动', emoji: '📖', difficulty: 2, image: img('read') },

  { id: 'chinese', word: 'Chinese', meaning: '中文；中国人；中国的', phonetic: '/ˌtʃaɪˈniːz/', unit: 2, levelId: 4, category: '学科', emoji: '🀄', difficulty: 3, acceptedAnswers: ['chinese'], image: '/assets/words-gen/chinese.webp' },
  { id: 'play', word: 'play', meaning: '玩耍', phonetic: '/pleɪ/', unit: 2, levelId: 4, category: '活动', emoji: '🎈', difficulty: 2, image: '/assets/words-gen/play.webp' },
  { id: 'game', word: 'game', meaning: '游戏', phonetic: '/ɡeɪm/', unit: 2, levelId: 4, category: '活动', emoji: '🎲', difficulty: 2, image: img('game') },
  { id: 'football', word: 'football', meaning: '足球运动', phonetic: '/ˈfʊtbɔːl/', unit: 2, levelId: 4, category: '运动', emoji: '⚽', difficulty: 3, image: img('football') },
  { id: 'basketball', word: 'basketball', meaning: '篮球运动', phonetic: '/ˈbɑːskɪtbɔːl/', unit: 2, levelId: 4, category: '运动', emoji: '🏀', difficulty: 4, image: img('basketball') },
  { id: 'always', word: 'always', meaning: '总是', phonetic: '/ˈɔːlweɪz/', unit: 2, levelId: 4, category: '频率', emoji: '🔁', difficulty: 3, image: '/assets/words-gen/always.webp' },

  // ===== Unit 3 社区与场所（关卡 5-6）=====
  { id: 'afternoon', word: 'afternoon', meaning: '下午', phonetic: '/ˌɑːftəˈnuːn/', unit: 3, levelId: 5, category: '时间', emoji: '🌇', difficulty: 4, image: '/assets/words-gen/afternoon.webp' },
  { id: 'there', word: 'there', meaning: '（表示存在或发生）；在那里', phonetic: '/ðeə(r)/', unit: 3, levelId: 5, category: '方位', emoji: '📍', difficulty: 3, image: '/assets/words-gen/there.webp' },
  { id: 'playground', word: 'playground', meaning: '游乐场；操场', phonetic: '/ˈpleɪɡraʊnd/', unit: 3, levelId: 5, category: '场所', emoji: '🛝', difficulty: 4, image: img('playground') },
  { id: 'park', word: 'park', meaning: '公园', phonetic: '/pɑːk/', unit: 3, levelId: 5, category: '场所', emoji: '🌳', difficulty: 2, image: img('park') },
  { id: 'over', word: 'over', meaning: '在……的远端（或对面）', phonetic: '/ˈəʊvə(r)/', unit: 3, levelId: 5, category: '方位', emoji: '↔️', difficulty: 2, image: '/assets/words-gen/over.webp' },
  { id: 'hospital', word: 'hospital', meaning: '医院', phonetic: '/ˈhɒspɪtl/', unit: 3, levelId: 5, category: '场所', emoji: '🏥', difficulty: 3, image: img('hospital') },
  { id: 'shop', word: 'shop', meaning: '商店', phonetic: '/ʃɒp/', unit: 3, levelId: 5, category: '场所', emoji: '🏪', difficulty: 2, image: img('shop') },
  { id: 'toilet', word: 'toilet', meaning: '厕所；卫生间', phonetic: '/ˈtɔɪlət/', unit: 3, levelId: 5, category: '场所', emoji: '🚻', difficulty: 3, image: img('toilet') },
  { id: 'bus-stop', word: 'bus stop', meaning: '公共汽车站', phonetic: '/bʌs stɒp/', unit: 3, levelId: 5, category: '场所', emoji: '🚌', difficulty: 3, image: img('bus-stop') },

  { id: 'library', word: 'library', meaning: '图书馆', phonetic: '/ˈlaɪbrəri/', unit: 3, levelId: 6, category: '场所', emoji: '📚', difficulty: 3, image: img('library') },
  { id: 'sport', word: 'sport', meaning: '体育运动', phonetic: '/spɔːt/', unit: 3, levelId: 6, category: '运动', emoji: '🏅', difficulty: 3, image: '/assets/words-gen/sport.webp' },
  { id: 'walk', word: 'walk', meaning: '散步；行走', phonetic: '/wɔːk/', unit: 3, levelId: 6, category: '活动', emoji: '🚶', difficulty: 2, image: '/assets/words-gen/walk.webp' },
  { id: 'community', word: 'community', meaning: '社区', phonetic: '/kəˈmjuːnəti/', unit: 3, levelId: 6, category: '场所', emoji: '🏘️', difficulty: 4, image: '/assets/words-gen/community.webp' },
  { id: 'favourite', word: 'favourite', meaning: '最喜欢的', phonetic: '/ˈfeɪvərɪt/', unit: 3, levelId: 6, category: '特征', emoji: '❤️', difficulty: 4, acceptedAnswers: ['favorite'], image: '/assets/words-gen/favourite.webp' },
  { id: 'place', word: 'place', meaning: '地方；场所', phonetic: '/pleɪs/', unit: 3, levelId: 6, category: '场所', emoji: '📌', difficulty: 3, image: '/assets/words-gen/place.webp' },
  { id: 'photo', word: 'photo', meaning: '照片', phonetic: '/ˈfəʊtəʊ/', unit: 3, levelId: 6, category: '物品', emoji: '📷', difficulty: 3, image: img('photo') },
  { id: 'story', word: 'story', meaning: '故事', phonetic: '/ˈstɔːri/', unit: 3, levelId: 6, category: '活动', emoji: '📖', difficulty: 3, image: img('story') },
  { id: 'buy', word: 'buy', meaning: '购买', phonetic: '/baɪ/', unit: 3, levelId: 6, category: '活动', emoji: '🛒', difficulty: 2, image: '/assets/words-gen/buy.webp' },

  // ===== Unit 4 职业与日常（关卡 7-8）=====
  { id: 'firefighter', word: 'firefighter', meaning: '消防队员', phonetic: '/ˈfaɪəfaɪtə(r)/', unit: 4, levelId: 7, category: '职业', emoji: '🧑‍🚒', difficulty: 4, image: img('firefighter') },
  { id: 'why', word: 'why', meaning: '为什么', phonetic: '/waɪ/', unit: 4, levelId: 7, category: '疑问', emoji: '❓', difficulty: 1, image: '/assets/words-gen/why.webp' },
  { id: 'driver', word: 'driver', meaning: '司机', phonetic: '/ˈdraɪvə(r)/', unit: 4, levelId: 7, category: '职业', emoji: '🚗', difficulty: 3, image: img('driver') },
  { id: 'important', word: 'important', meaning: '重要的', phonetic: '/ɪmˈpɔːtnt/', unit: 4, levelId: 7, category: '特征', emoji: '❗', difficulty: 4, image: '/assets/words-gen/important.webp' },
  { id: 'cleaner', word: 'cleaner', meaning: '清洁工', phonetic: '/ˈkliːnə(r)/', unit: 4, levelId: 7, category: '职业', emoji: '🧹', difficulty: 3, image: img('cleaner') },
  { id: 'cook-noun', word: 'cook', meaning: '厨师', phonetic: '/kʊk/', unit: 4, levelId: 7, category: '职业', emoji: '👨‍🍳', difficulty: 1, image: img('cook') },
  { id: 'delivery-worker', word: 'delivery worker', meaning: '快递员', phonetic: '/dɪˈlɪvəri ˈwɜːkə(r)/', unit: 4, levelId: 7, category: '职业', emoji: '📦', difficulty: 4, image: img('delivery-worker') },
  { id: 'police-officer', word: 'police officer', meaning: '警察；警员', phonetic: '/pəˈliːs ˈɒfɪsə(r)/', unit: 4, levelId: 7, category: '职业', emoji: '👮', difficulty: 4, image: img('police-officer') },

  { id: 'a-lot-of', word: 'a lot of', meaning: '大量；许多', phonetic: '/ə lɒt əv/', unit: 4, levelId: 8, category: '数量', emoji: '🔢', difficulty: 3, image: '/assets/words-gen/alotof.webp' },
  { id: 'now', word: 'now', meaning: '现在', phonetic: '/naʊ/', unit: 4, levelId: 8, category: '时间', emoji: '⏰', difficulty: 1, image: '/assets/words-gen/now.webp' },
  { id: 'make-the-bed', word: 'make the bed', meaning: '铺床', phonetic: '/meɪk ðə bed/', unit: 4, levelId: 8, category: '家务', emoji: '🛏️', difficulty: 4, image: img('make-the-bed') },
  { id: 'old', word: 'old', meaning: '过去的；年纪大的；老的', phonetic: '/əʊld/', unit: 4, levelId: 8, category: '特征', emoji: '👴', difficulty: 1, image: '/assets/words-gen/old.webp' },
  { id: 'tell', word: 'tell', meaning: '讲述；告诉', phonetic: '/tel/', unit: 4, levelId: 8, category: '活动', emoji: '🗣️', difficulty: 2, image: '/assets/words-gen/tell.webp' },
  { id: 'everyone', word: 'everyone', meaning: '每人', phonetic: '/ˈevriwʌn/', unit: 4, levelId: 8, category: '人物', emoji: '👨‍👩‍👧‍👦', difficulty: 4, image: '/assets/words-gen/everyone.webp' },
  { id: 'ms', word: 'Ms', meaning: '（女士）女士', phonetic: '/mɪz/', unit: 4, levelId: 8, category: '人物', emoji: '👩', difficulty: 1, acceptedAnswers: ['ms.', 'Ms.'], image: '/assets/words-gen/ms.webp' },

  // ===== Unit 5 天气（关卡 9-11）=====
  { id: 'speak', word: 'speak', meaning: '说话；发言', phonetic: '/spiːk/', unit: 5, levelId: 9, category: '活动', emoji: '💬', difficulty: 3, image: '/assets/words-gen/speak.webp' },
  { id: 'weather', word: 'weather', meaning: '天气', phonetic: '/ˈweðə(r)/', unit: 5, levelId: 9, category: '天气', emoji: '🌤️', difficulty: 4, image: '/assets/words-gen/weather.webp' },
  { id: 'sunny', word: 'sunny', meaning: '阳光充足的', phonetic: '/ˈsʌni/', unit: 5, levelId: 9, category: '天气', emoji: '☀️', difficulty: 3, image: img('sunny') },
  { id: 'hot', word: 'hot', meaning: '热的', phonetic: '/hɒt/', unit: 5, levelId: 9, category: '天气', emoji: '🥵', difficulty: 1, image: img('hot') },
  { id: 'bad', word: 'bad', meaning: '令人不快的；坏的', phonetic: '/bæd/', unit: 5, levelId: 9, category: '特征', emoji: '👎', difficulty: 1, image: '/assets/words-gen/bad.webp' },
  { id: 'cold', word: 'cold', meaning: '冷的', phonetic: '/kəʊld/', unit: 5, levelId: 9, category: '天气', emoji: '🥶', difficulty: 2, image: img('cold') },
  { id: 'windy', word: 'windy', meaning: '多风的', phonetic: '/ˈwɪndi/', unit: 5, levelId: 9, category: '天气', emoji: '💨', difficulty: 3, image: img('windy') },
  { id: 'cloudy', word: 'cloudy', meaning: '多云的', phonetic: '/ˈklaʊdi/', unit: 5, levelId: 9, category: '天气', emoji: '☁️', difficulty: 3, image: img('cloudy') },

  { id: 'rainy', word: 'rainy', meaning: '阴雨的', phonetic: '/ˈreɪni/', unit: 5, levelId: 10, category: '天气', emoji: '🌧️', difficulty: 3, image: img('rainy') },
  { id: 'snowy', word: 'snowy', meaning: '多雪的', phonetic: '/ˈsnəʊi/', unit: 5, levelId: 10, category: '天气', emoji: '🌨️', difficulty: 3, image: img('snowy') },
  { id: 'cool', word: 'cool', meaning: '凉爽的', phonetic: '/kuːl/', unit: 5, levelId: 10, category: '天气', emoji: '🍃', difficulty: 2, image: '/assets/words-gen/cool.webp' },
  { id: 'warm', word: 'warm', meaning: '温暖的', phonetic: '/wɔːm/', unit: 5, levelId: 10, category: '天气', emoji: '🌞', difficulty: 2, image: '/assets/words-gen/warm.webp' },
  { id: 'tomorrow', word: 'tomorrow', meaning: '在明天', phonetic: '/təˈmɒrəʊ/', unit: 5, levelId: 10, category: '时间', emoji: '📅', difficulty: 4, image: '/assets/words-gen/tomorrow.webp' },
  { id: 'rain', word: 'rain', meaning: '下雨；雨', phonetic: '/reɪn/', unit: 5, levelId: 10, category: '天气', emoji: '☔', difficulty: 2, image: img('rain') },
  { id: 'closed', word: 'closed', meaning: '关闭的', phonetic: '/kləʊzd/', unit: 5, levelId: 10, category: '状态', emoji: '🚪', difficulty: 3, image: img('closed') },
  { id: 'film', word: 'film', meaning: '电影', phonetic: '/fɪlm/', unit: 5, levelId: 10, category: '娱乐', emoji: '🎬', difficulty: 2, image: img('film') },

  { id: 'idea', word: 'idea', meaning: '想法；主意', phonetic: '/aɪˈdɪə/', unit: 5, levelId: 11, category: '思维', emoji: '💡', difficulty: 3, image: '/assets/words-gen/idea.webp' },
  { id: 'fly', word: 'fly', meaning: '操纵（飞行器等）；飞', phonetic: '/flaɪ/', unit: 5, levelId: 11, category: '活动', emoji: '🕊️', difficulty: 2, image: '/assets/words-gen/fly.webp' },
  { id: 'kite', word: 'kite', meaning: '风筝', phonetic: '/kaɪt/', unit: 5, levelId: 11, category: '物品', emoji: '🪁', difficulty: 2, image: img('kite') },
  { id: 'snowman', word: 'snowman', meaning: '雪人', phonetic: '/ˈsnəʊmæn/', unit: 5, levelId: 11, category: '物品', emoji: '⛄', difficulty: 3, image: img('snowman') },
  { id: 'fun', word: 'fun', meaning: '享乐；乐趣', phonetic: '/fʌn/', unit: 5, levelId: 11, category: '状态', emoji: '🎉', difficulty: 1, image: '/assets/words-gen/fun.webp' },
  { id: 'their', word: 'their', meaning: '他们的；她们的；它们的', phonetic: '/ðeə(r)/', unit: 5, levelId: 11, category: '特征', emoji: '👪', difficulty: 3, image: '/assets/words-gen/their.webp' },
  { id: 'swim', word: 'swim', meaning: '游泳', phonetic: '/swɪm/', unit: 5, levelId: 11, category: '运动', emoji: '🏊', difficulty: 2, image: img('swim') },
  { id: 'sydney', word: 'Sydney', meaning: '悉尼', phonetic: '/ˈsɪdni/', unit: 5, levelId: 11, category: '地点', emoji: '🌉', difficulty: 3, image: '/assets/words-gen/sydney.webp' },

  // ===== Unit 6 衣物与季节（关卡 12-14）=====
  { id: 'whose', word: 'whose', meaning: '谁的', phonetic: '/huːz/', unit: 6, levelId: 12, category: '疑问', emoji: '🤔', difficulty: 2, image: '/assets/words-gen/whose.webp' },
  { id: 'sweater', word: 'sweater', meaning: '毛衣', phonetic: '/ˈswetə(r)/', unit: 6, levelId: 12, category: '衣物', emoji: '🧶', difficulty: 3, image: img('sweater') },
  { id: 'sock', word: 'sock', meaning: '短袜', phonetic: '/sɒk/', unit: 6, levelId: 12, category: '衣物', emoji: '🧦', difficulty: 2, image: img('sock') },
  { id: 'mine', word: 'mine', meaning: '我的', phonetic: '/maɪn/', unit: 6, levelId: 12, category: '特征', emoji: '🙋', difficulty: 2, image: '/assets/words-gen/mine.webp' },
  { id: 'wear', word: 'wear', meaning: '穿；戴', phonetic: '/weə(r)/', unit: 6, levelId: 12, category: '动作', emoji: '👕', difficulty: 2, image: '/assets/words-gen/wear.webp' },
  { id: 'shirt', word: 'shirt', meaning: '衬衫', phonetic: '/ʃɜːt/', unit: 6, levelId: 12, category: '衣物', emoji: '👔', difficulty: 2, image: img('shirt') },
  { id: 'coat', word: 'coat', meaning: '大衣；外套', phonetic: '/kəʊt/', unit: 6, levelId: 12, category: '衣物', emoji: '🧥', difficulty: 2, image: img('coat') },

  { id: 'dress', word: 'dress', meaning: '连衣裙', phonetic: '/dres/', unit: 6, levelId: 13, category: '衣物', emoji: '👗', difficulty: 2, image: img('dress') },
  { id: 'glove', word: 'glove', meaning: '手套', phonetic: '/ɡlʌv/', unit: 6, levelId: 13, category: '衣物', emoji: '🧤', difficulty: 2, image: img('glove') },
  { id: 't-shirt', word: 'T-shirt', meaning: 'T恤衫', phonetic: '/ˈtiː ʃɜːt/', unit: 6, levelId: 13, category: '衣物', emoji: '👕', difficulty: 3, image: img('t-shirt') },
  { id: 'which', word: 'which', meaning: '哪一个；哪些', phonetic: '/wɪtʃ/', unit: 6, levelId: 13, category: '疑问', emoji: '🔍', difficulty: 3, image: '/assets/words-gen/which.webp' },
  { id: 'season', word: 'season', meaning: '季节', phonetic: '/ˈsiːzn/', unit: 6, levelId: 13, category: '季节', emoji: '🍂', difficulty: 3, image: '/assets/words-gen/season.webp' },
  { id: 'winter', word: 'winter', meaning: '冬天', phonetic: '/ˈwɪntə(r)/', unit: 6, levelId: 13, category: '季节', emoji: '❄️', difficulty: 3, image: img('winter') },
  { id: 'spring', word: 'spring', meaning: '春天', phonetic: '/sprɪŋ/', unit: 6, levelId: 13, category: '季节', emoji: '🌸', difficulty: 3, image: img('spring') },

  { id: 'summer', word: 'summer', meaning: '夏天', phonetic: '/ˈsʌmə(r)/', unit: 6, levelId: 14, category: '季节', emoji: '🌞', difficulty: 3, image: img('summer') },
  { id: 'autumn', word: 'autumn', meaning: '秋天', phonetic: '/ˈɔːtəm/', unit: 6, levelId: 14, category: '季节', emoji: '🍁', difficulty: 3, image: img('autumn') },
  { id: 'snow', word: 'snow', meaning: '下雪；雪', phonetic: '/snəʊ/', unit: 6, levelId: 14, category: '天气', emoji: '❄️', difficulty: 2, image: img('snow') },
  { id: 'fall', word: 'fall', meaning: '落下', phonetic: '/fɔːl/', unit: 6, levelId: 14, category: '动作', emoji: '🍂', difficulty: 2, image: '/assets/words-gen/fall.webp' },
  { id: 'leaf', word: 'leaf', meaning: '叶', phonetic: '/liːf/', unit: 6, levelId: 14, category: '自然', emoji: '🍃', difficulty: 2, image: img('leaf') },
  { id: 'get-together', word: 'get together', meaning: '聚会', phonetic: '/ɡet təˈɡeðə(r)/', unit: 6, levelId: 14, category: '活动', emoji: '🥳', difficulty: 4, image: img('get-together') },
  { id: 'then', word: 'then', meaning: '然后；那时', phonetic: '/ðen/', unit: 6, levelId: 14, category: '时间', emoji: '⏭️', difficulty: 1, image: '/assets/words-gen/then.webp' },
]

export const LEVELS: LevelDef[] = [
  { id: 1, unit: 1, title: '职业广场', subtitle: '认识身边的工作' },
  { id: 2, unit: 1, title: '温暖小屋', subtitle: '一起做家务' },
  { id: 3, unit: 2, title: '朋友公园', subtitle: '他是什么样的人' },
  { id: 4, unit: 2, title: '秘密花园', subtitle: '一起玩耍' },
  { id: 5, unit: 3, title: '社区街道', subtitle: '走走看看' },
  { id: 6, unit: 3, title: '城市广场', subtitle: '我最喜欢的地方' },
  { id: 7, unit: 4, title: '忙碌工坊', subtitle: '城市里的职业' },
  { id: 8, unit: 4, title: '值班岗亭', subtitle: '现在在做什么' },
  { id: 9, unit: 5, title: '晴天山坡', subtitle: '今天的天气' },
  { id: 10, unit: 5, title: '雨雪小径', subtitle: '冷与暖' },
  { id: 11, unit: 5, title: '风云高塔', subtitle: '明天的计划' },
  { id: 12, unit: 6, title: '衣柜城堡', subtitle: '这是谁的衣服' },
  { id: 13, unit: 6, title: '换装舞会', subtitle: '挑一件喜欢的' },
  { id: 14, unit: 6, title: '四季花园', subtitle: '春夏秋冬' },
]

export const UNIT_TITLES: Record<number, string> = {
  1: 'Unit 1 · 职业与家务',
  2: 'Unit 2 · 朋友与特征',
  3: 'Unit 3 · 社区与场所',
  4: 'Unit 4 · 职业与日常',
  5: 'Unit 5 · 天气',
  6: 'Unit 6 · 衣物与季节',
}

export const WORD_MAP = new Map(WORDS.map((word) => [word.id, word]))

export function wordsOfLevel(levelId: number): WordEntry[] {
  return WORDS.filter((word) => word.levelId === levelId)
}
