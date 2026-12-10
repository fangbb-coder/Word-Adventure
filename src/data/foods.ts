/** 商店食物配置：改动价格 / 台词只需改这里，无需动业务逻辑 */

export interface FoodDef {
  id: string
  /** 中文名 */
  name: string
  /** 英文单词（购买时朗读，顺带识词） */
  word: string
  emoji: string
  /** 购买价格（金币） */
  price: number
  /** 喂食恢复的饱食度 */
  fullness: number
  /** 喂食台词池（随机一条，走 Web Speech 中文朗读） */
  lines: string[]
  /** 英文感叹词（喂食时用英文语音朗读） */
  cheer: string
}

export const FOODS: FoodDef[] = [
  {
    id: 'biscuit',
    name: '饼干',
    word: 'biscuit',
    emoji: '🍪',
    price: 10,
    fullness: 10,
    lines: ['咔嚓咔嚓，饼干好脆呀！', '小口小口吃，真香！'],
    cheer: 'Crunchy!',
  },
  {
    id: 'apple',
    name: '苹果',
    word: 'apple',
    emoji: '🍎',
    price: 20,
    fullness: 20,
    lines: ['苹果甜甜的，好喜欢！', '咬一口苹果，脆脆的！'],
    cheer: 'Yummy!',
  },
  {
    id: 'blueberry',
    name: '蓝莓',
    word: 'blueberry',
    emoji: '🫐',
    price: 25,
    fullness: 25,
    lines: ['蓝莓一颗一颗，酸甜酸甜的！', '小小的蓝莓，好可爱呀！'],
    cheer: 'Sweet!',
  },
  {
    id: 'carrot',
    name: '胡萝卜',
    word: 'carrot',
    emoji: '🥕',
    price: 35,
    fullness: 35,
    lines: ['咔嚓！胡萝卜脆脆的！', '吃胡萝卜，眼睛亮晶晶！'],
    cheer: 'Crunch!',
  },
  {
    id: 'cake',
    name: '蛋糕',
    word: 'cake',
    emoji: '🍰',
    price: 50,
    fullness: 50,
    lines: ['哇，是蛋糕！太幸福了！', '蛋糕软软的，甜甜的！'],
    cheer: 'Delicious!',
  },
  {
    id: 'drumstick',
    name: '鸡腿',
    word: 'drumstick',
    emoji: '🍗',
    price: 60,
    fullness: 60,
    lines: ['哇！是香喷喷的鸡腿！我要开动啦！', '鸡腿油亮亮的，好香呀！'],
    cheer: 'Yummy!',
  },
]

export function getFood(foodId: string): FoodDef | undefined {
  return FOODS.find((food) => food.id === foodId)
}
