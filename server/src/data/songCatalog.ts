// 此文件由 scripts/generate-naige-songs.mjs 自动生成，请不要手动修改。
// 重新生成：npm run songs:build

export interface SongLyricLine {
  t: number;
  text: string;
}

export interface SongPalette {
  bg: string;
  accent: string;
  ink: string;
  soft: string;
}

export type SongSource = 'builtin' | 'netease' | 'qq' | 'kugou' | 'kuwo';

export interface SongDef {
  id: string;
  source: SongSource;
  title: string;
  artist: string;
  album: string;
  tags: string[];
  icon: string;
  palette: SongPalette;
  bpm: number;
  durationMs: number;
  audioUrl: string;
  coverUrl: string;
  lyrics: SongLyricLine[];
}

export const SONG_CATALOG: SongDef[] = [
  {
    "id": "moon-on-milkfoam",
    "source": "builtin",
    "title": "奶盖上的月亮",
    "artist": "奶家乐队",
    "album": "夜航奶歌",
    "tags": [
      "轻快",
      "City Pop"
    ],
    "icon": "moon",
    "palette": {
      "bg": "#ffd9c0",
      "accent": "#e07a4f",
      "ink": "#5a2a18",
      "soft": "#fff3ea"
    },
    "bpm": 92,
    "durationMs": 99130,
    "audioUrl": "/assets/music/naige/moon-on-milkfoam.mp3",
    "coverUrl": "",
    "lyrics": [
      {
        "t": 10435,
        "text": "窗外路灯把影子拉长"
      },
      {
        "t": 15652,
        "text": "杯里的奶盖晃呀晃"
      },
      {
        "t": 20870,
        "text": "你说今晚的风有点甜"
      },
      {
        "t": 26087,
        "text": "像第一口云朵的绵软"
      },
      {
        "t": 31304,
        "text": "月亮浮在奶盖上面"
      },
      {
        "t": 36522,
        "text": "一圈一圈慢慢打转"
      },
      {
        "t": 41739,
        "text": "我们把烦恼留在杯底"
      },
      {
        "t": 46957,
        "text": "只带走此刻的微甜"
      },
      {
        "t": 52174,
        "text": "如果夜再长一点"
      },
      {
        "t": 57391,
        "text": "如果星星再近一点"
      },
      {
        "t": 62609,
        "text": "就借这一杯月光"
      },
      {
        "t": 67826,
        "text": "和你把晚风喝完"
      },
      {
        "t": 73043,
        "text": "路灯睡了 云也困了"
      },
      {
        "t": 78261,
        "text": "奶盖上的月亮还在"
      },
      {
        "t": 83478,
        "text": "它轻轻说 别急着回家"
      },
      {
        "t": 88696,
        "text": "把这一刻再多停一会儿"
      }
    ]
  },
  {
    "id": "orange-soda-afternoon",
    "source": "builtin",
    "title": "橘子汽水午后",
    "artist": "奶家乐队",
    "album": "晴天收藏夹",
    "tags": [
      "清新",
      "Indie Pop"
    ],
    "icon": "sun",
    "palette": {
      "bg": "#ffe6a8",
      "accent": "#f08a2c",
      "ink": "#5b3410",
      "soft": "#fff8e6"
    },
    "bpm": 108,
    "durationMs": 84444,
    "audioUrl": "/assets/music/naige/orange-soda-afternoon.mp3",
    "coverUrl": "",
    "lyrics": [
      {
        "t": 8889,
        "text": "午后的风推开窗"
      },
      {
        "t": 13333,
        "text": "橘子汽水冒着光"
      },
      {
        "t": 17778,
        "text": "气泡跳上我的指尖"
      },
      {
        "t": 22222,
        "text": "说今天适合去流浪"
      },
      {
        "t": 26667,
        "text": "单车铃铛叮当响"
      },
      {
        "t": 31111,
        "text": "树影在裙角摇晃"
      },
      {
        "t": 35556,
        "text": "我们把时间折成纸飞机"
      },
      {
        "t": 40000,
        "text": "飞过安静的操场"
      },
      {
        "t": 44444,
        "text": "哎呀 夏天有点长"
      },
      {
        "t": 48889,
        "text": "哎呀 心跳有点响"
      },
      {
        "t": 53333,
        "text": "借一口橘子味的阳光"
      },
      {
        "t": 57778,
        "text": "把好心情都收藏"
      },
      {
        "t": 62222,
        "text": "云朵慢慢 路过屋檐"
      },
      {
        "t": 66667,
        "text": "蝉声把午后唱得很甜"
      },
      {
        "t": 71111,
        "text": "不用急着去哪里"
      },
      {
        "t": 75556,
        "text": "和你浪费整个晴天"
      }
    ]
  },
  {
    "id": "asteroid-roaming",
    "source": "builtin",
    "title": "小行星漫游",
    "artist": "奶家电子星",
    "album": "轨道来信",
    "tags": [
      "电子",
      "Synthwave"
    ],
    "icon": "planet",
    "palette": {
      "bg": "#c9c2ff",
      "accent": "#5b5bd6",
      "ink": "#211d52",
      "soft": "#f1efff"
    },
    "bpm": 118,
    "durationMs": 77288,
    "audioUrl": "/assets/music/naige/asteroid-roaming.mp3",
    "coverUrl": "",
    "lyrics": [
      {
        "t": 8136,
        "text": "倒数三秒关掉地心引力"
      },
      {
        "t": 12203,
        "text": "耳机里传来遥远的潮汐"
      },
      {
        "t": 16271,
        "text": "我们像两颗小小行星"
      },
      {
        "t": 20339,
        "text": "在夜色的轨道里相遇"
      },
      {
        "t": 24407,
        "text": "霓虹在玻璃上流动"
      },
      {
        "t": 28475,
        "text": "城市变成一片星海"
      },
      {
        "t": 32542,
        "text": "把今天的疲惫调成静音"
      },
      {
        "t": 36610,
        "text": "让鼓点带我离开"
      },
      {
        "t": 40678,
        "text": "漫游 漫游 穿过云层背后"
      },
      {
        "t": 44746,
        "text": "别问终点有没有"
      },
      {
        "t": 48814,
        "text": "只要此刻你在我左右"
      },
      {
        "t": 52881,
        "text": "星尘落在我们的肩头"
      },
      {
        "t": 56949,
        "text": "向前走 不回头"
      },
      {
        "t": 61017,
        "text": "下一个星系还在等我们"
      },
      {
        "t": 65085,
        "text": "把未来说得很轻很轻"
      },
      {
        "t": 69153,
        "text": "乘着今晚的风去远行"
      }
    ]
  },
  {
    "id": "evening-radio",
    "source": "builtin",
    "title": "晚风收音机",
    "artist": "奶家乐队",
    "album": "慢速频道",
    "tags": [
      "Lo-fi",
      "放松"
    ],
    "icon": "radio",
    "palette": {
      "bg": "#cde8da",
      "accent": "#4f9d7a",
      "ink": "#1f4134",
      "soft": "#eef8f3"
    },
    "bpm": 84,
    "durationMs": 108571,
    "audioUrl": "/assets/music/naige/evening-radio.mp3",
    "coverUrl": "",
    "lyrics": [
      {
        "t": 11429,
        "text": "打开窗 让晚风进来"
      },
      {
        "t": 17143,
        "text": "旧收音机沙沙地响"
      },
      {
        "t": 22857,
        "text": "主持人说今晚有雨"
      },
      {
        "t": 28571,
        "text": "我却听见星星在唱"
      },
      {
        "t": 34286,
        "text": "泡一杯热茶 把台灯调暗"
      },
      {
        "t": 40000,
        "text": "楼下的猫脚步很慢"
      },
      {
        "t": 45714,
        "text": "白天没说完的话"
      },
      {
        "t": 51429,
        "text": "都交给这段温柔音浪"
      },
      {
        "t": 57143,
        "text": "调到那个熟悉的频道"
      },
      {
        "t": 62857,
        "text": "让时间变得更慢一点"
      },
      {
        "t": 68571,
        "text": "如果明天依然很忙"
      },
      {
        "t": 74286,
        "text": "就借今晚好好失眠"
      },
      {
        "t": 80000,
        "text": "晚风穿过旧街巷"
      },
      {
        "t": 85714,
        "text": "把心事吹成月光"
      },
      {
        "t": 91429,
        "text": "我在这里 轻轻跟着哼"
      },
      {
        "t": 97143,
        "text": "等夜色慢慢收场"
      }
    ]
  },
  {
    "id": "dragon-nap-song",
    "source": "builtin",
    "title": "奶龙打盹歌",
    "artist": "奶家八音盒",
    "album": "睡前小星球",
    "tags": [
      "治愈",
      "八音盒"
    ],
    "icon": "cloud",
    "palette": {
      "bg": "#ffe0e8",
      "accent": "#ef8fa8",
      "ink": "#5a2c43",
      "soft": "#fff2f6"
    },
    "bpm": 88,
    "durationMs": 92727,
    "audioUrl": "/assets/music/naige/dragon-nap-song.mp3",
    "coverUrl": "",
    "lyrics": [
      {
        "t": 10909,
        "text": "太阳躲到山的那边"
      },
      {
        "t": 16364,
        "text": "小奶龙打了个哈欠"
      },
      {
        "t": 21818,
        "text": "云朵盖好软软的被子"
      },
      {
        "t": 27273,
        "text": "月亮把灯留了一遍"
      },
      {
        "t": 32727,
        "text": "风轻轻 吹过窗边"
      },
      {
        "t": 38182,
        "text": "梦里有一片甜甜的田"
      },
      {
        "t": 43636,
        "text": "数着星星一二三四"
      },
      {
        "t": 49091,
        "text": "小秘密都藏进枕头里面"
      },
      {
        "t": 54545,
        "text": "困了呀 就闭上眼睛"
      },
      {
        "t": 60000,
        "text": "今天的故事讲到这里"
      },
      {
        "t": 65455,
        "text": "等明天太阳升起来"
      },
      {
        "t": 70909,
        "text": "再去追新的奇迹"
      },
      {
        "t": 76364,
        "text": "晚安 小奶龙"
      },
      {
        "t": 81818,
        "text": "晚安 所有做梦的人"
      }
    ]
  },
  {
    "id": "before-rain-stops",
    "source": "builtin",
    "title": "雨停之前",
    "artist": "奶家乐队",
    "album": "蓝色屋檐",
    "tags": [
      "抒情",
      "钢琴"
    ],
    "icon": "rain",
    "palette": {
      "bg": "#c4d6e6",
      "accent": "#527b9c",
      "ink": "#1e3348",
      "soft": "#eef4fa"
    },
    "bpm": 76,
    "durationMs": 120000,
    "audioUrl": "/assets/music/naige/before-rain-stops.mp3",
    "coverUrl": "",
    "lyrics": [
      {
        "t": 12632,
        "text": "雨滴敲着玻璃的节奏"
      },
      {
        "t": 18947,
        "text": "街上的伞低着头"
      },
      {
        "t": 25263,
        "text": "我在便利店门口等着"
      },
      {
        "t": 31579,
        "text": "等雨停 也等你经过"
      },
      {
        "t": 37895,
        "text": "这座城市总是太匆忙"
      },
      {
        "t": 44211,
        "text": "把话都留给屏幕"
      },
      {
        "t": 50526,
        "text": "可我还是想亲口告诉你"
      },
      {
        "t": 56842,
        "text": "今天也辛苦了哦"
      },
      {
        "t": 63158,
        "text": "雨停之前 再陪我一会儿"
      },
      {
        "t": 69474,
        "text": "听水洼里的天空"
      },
      {
        "t": 75789,
        "text": "要是你来的话"
      },
      {
        "t": 82105,
        "text": "我会把伞往你那边挪"
      },
      {
        "t": 88421,
        "text": "路灯倒映着湿润的街"
      },
      {
        "t": 94737,
        "text": "风把雨丝吹得很斜"
      },
      {
        "t": 101053,
        "text": "等天晴以后 我还在原地"
      },
      {
        "t": 107368,
        "text": "等雨停 也等你经过"
      }
    ]
  }
];
