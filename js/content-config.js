/* =====================================================================
   图片配置
   图片统一放在与 index.html 同级的 images/ 文件夹，文件名必须与下面一致（全小写、.webp）。
   不存在的图片会自动隐藏，不会出现空框。想加说明文字（点开大图时显示）可写成：
     { src: "images/xxx.webp", caption: "放映现场" }
   ===================================================================== */
window.SITE_TEXT = {};
window.SITE_IMAGES = {
  /* 图片放在与 index.html 同级的 images/ 文件夹，文件名 = 下面的键名 + .webp（全小写，见各行）。
     图片组是 键名-01.webp、键名-02.webp…… 按顺序；文件不存在的位置会自动隐藏，不会留空框。
     校内获奖是纯文字榜单，不需要图片。 */
  "profile": "images/profile.webp",   // 证件照（竖图最佳）
  "baihua-hero": "images/baihua-hero.webp",   // 百花奖颁奖典礼（横向大图，通栏展示）
  "jury-baihua": "images/jury-baihua.webp",   // 终评观众评委聘书
  "baihua-doc-2": "images/baihua-doc-2.webp",   // 央视《新闻联播》播报
  "baihua-doc-1": "images/baihua-doc-1.webp",   // 提名表彰典礼
  "jury-bjiff31": "images/jury-bjiff31.webp",   // 时间线：第31届北京大学生电影节 聘书
  "jury-ai": "images/jury-ai.webp",   // 时间线：2024 大学生AI艺术季 聘书
  "jury-changan": "images/jury-changan.webp",   // 时间线：长安城真实影像计划 证书
  "jury-bjiff32": "images/jury-bjiff32.webp",   // 时间线：第32届北京大学生电影节 聘书
  "jury-ai25": "images/jury-ai25.webp",   // 时间线：2025 大学生AI艺术季 聘书
  "jury-ai26": "images/jury-ai26.webp",   // 时间线：2026 大学生AI艺术季 聘书
  "jinshi-ep-1": ["images/jinshi-ep-1-01.webp", "images/jinshi-ep-1-02.webp", "images/jinshi-ep-1-03.webp"],   // 第一期：现场、《问山》（一排 3 张）
  "jinshi-ep-2": ["images/jinshi-ep-2-01.webp", "images/jinshi-ep-2-02.webp", "images/jinshi-ep-2-03.webp"],   // 第二期：现场、《千里送鹤》（一排 3 张）
  "jinshi-ep-3": ["images/jinshi-ep-3-01.webp", "images/jinshi-ep-3-02.webp", "images/jinshi-ep-3-03.webp", "images/jinshi-ep-3-04.webp"],   // 第三期：《本命年》《湘女萧萧》、现场（一排 4 张）
  "jinshi-ep-4": ["images/jinshi-ep-4-01.webp", "images/jinshi-ep-4-02.webp", "images/jinshi-ep-4-03.webp", "images/jinshi-ep-4-04.webp"],   // 第四期：杨超、张锡贵（一排 4 张）
  "jinshi-ep-5": ["images/jinshi-ep-5-01.webp", "images/jinshi-ep-5-02.webp", "images/jinshi-ep-5-03.webp", "images/jinshi-ep-5-04.webp", "images/jinshi-ep-5-05.webp"],   // 第五期：海报、现场（一排 5 张）
  "jinshi-ep-6": ["images/jinshi-ep-6-01.webp", "images/jinshi-ep-6-02.webp", "images/jinshi-ep-6-03.webp", "images/jinshi-ep-6-04.webp"],   // 第六期：海报、放映作品、现场（一排 4 张）
  "jinshi-screening": ["images/jinshi-screening-01.webp", "images/jinshi-screening-02.webp", "images/jinshi-screening-03.webp", "images/jinshi-screening-04.webp", "images/jinshi-screening-05.webp", "images/jinshi-screening-06.webp", "images/jinshi-screening-07.webp", "images/jinshi-screening-08.webp"],   // 院线放映作品（一排 8 张）
  "jinshi-material": ["images/jinshi-material-01.webp", "images/jinshi-material-02.webp", "images/jinshi-material-03.webp", "images/jinshi-material-04.webp", "images/jinshi-material-05.webp", "images/jinshi-material-06.webp"],   // 部分物料展示（一排 6 张）
  "snow-notes": "images/snow-notes.webp",   // 创作材料
  "snow-1": "images/snow-1.webp",   // 金熊猫 入围证书
  "snow-2": "images/snow-2.webp",   // 金海燕 入围
  "snow-3": "images/snow-3.webp",   // 新西部 二等奖
  "doc-poster": "images/doc-poster.webp",   // 海报（竖图）
  "doc-still-1": "images/doc-still-1.webp",   // 剧照 01（通栏）
  "doc-still-2": "images/doc-still-2.webp",   // 剧照 02
  "doc-still-3": "images/doc-still-3.webp",   // 剧照 03
  "publication-1-1": "images/publication-1-01.webp",   // 第 1 篇 · 照片位 01
  "publication-1-2": "images/publication-1-02.webp",   // 第 1 篇 · 照片位 02
  "publication-1-3": "images/publication-1-03.webp",   // 第 1 篇 · 照片位 03
  "publication-2-1": "images/publication-2-01.webp",   // 第 2 篇 · 照片位 01
  "publication-3-1": "images/publication-3-01.webp",   // 第 3 篇 · 照片位 01
  "publication-3-2": "images/publication-3-02.webp",   // 第 3 篇 · 照片位 02
  "publication-3-3": "images/publication-3-03.webp",   // 第 3 篇 · 照片位 03
  "review-love-poster": "images/review-love-poster.webp",   // 《我爱你！》电影视觉
  "review-love-published": "images/review-love-published.webp",   // 发表页面
  "award-zj": "images/award-zj.webp",   // 浙江大学生电影季 最佳学术奖证书
  "award-aotu": "images/award-aotu.webp",   // 凹凸镜 三等奖
  "award-ts3b": "images/award-ts3b.webp",   // 泰山 铜奖《我爱你！》
  "award-ts3a": "images/award-ts3a.webp",   // 泰山 铜奖《年会不能停》
  "architecture-intro": ["images/architecture-intro-01.webp", "images/architecture-intro-02.webp", "images/architecture-intro-03.webp"],   // 项目图（3 张，一排）
  "architecture-field": ["images/architecture-field-01.webp", "images/architecture-field-02.webp", "images/architecture-field-03.webp", "images/architecture-field-04.webp", "images/architecture-field-05.webp", "images/architecture-field-06.webp", "images/architecture-field-07.webp", "images/architecture-field-08.webp", "images/architecture-field-09.webp", "images/architecture-field-10.webp", "images/architecture-field-11.webp", "images/architecture-field-12.webp"],   // 研学现场：01-08 横图（两排各 4 张）、09-12 竖图（一排 4 张）
  "cp-caofeisheng": "images/cp-caofeisheng.webp",   // 《草吠声》
  "cp-baiyihouniao": "images/cp-baiyihouniao.webp",   // 《白日候鸟》
  "cp-laoma": "images/cp-laoma.webp",   // 《老马》
  "cp-yuping": "images/cp-yuping.webp",   // 《玉萍》
  "cp-gongyuanriji": "images/cp-gongyuanriji.webp",   // 《公园日记》
  "cp-lindongguohou": "images/cp-lindongguohou.webp",   // 《凛冬过后》
  "cp-wanzhuoyishi": "images/cp-wanzhuoyishi.webp",   // 《晚酌与仪式》
  "cp-wuwangbei": "images/cp-wuwangbei.webp",   // 《雾往北，将天晴》
  "cp-pusa": "images/cp-pusa.webp"   // 《菩萨：好好好》
};
