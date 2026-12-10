# 大肠杆菌 KEGG 蛋白图鉴

**在线展示：<https://zyyk78.github.io/Protein/>**

一个本地运行的蛋白抽卡小游戏。卡池限定为大肠杆菌 K-12 MG1655，收录
**1,253 个真实蛋白**和 **43 条 KEGG 通路包**，稀有度分布为：

| 档位 | 数量 | 排名范围 |
|---|---:|---:|
| UR | 13 | 1–13 |
| SSR | 44 | 14–57 |
| SR | 151 | 58–208 |
| R | 351 | 209–559 |
| N | 694 | 560–1,253 |

## 启动

必须通过 HTTP 打开，不能直接双击 `index.html`：

```bash
npm start
```

浏览器访问 <http://127.0.0.1:8787/>。

## 数据来源

- **通路和基因**：KEGG REST，`eco` / K-12 MG1655。
- **蛋白身份**：UniProtKB reviewed reference proteome `UP000000625`。
- **高稀有度结构卡面**：优先使用 RCSB PDB 中与目标蛋白序列同一性至少
  98% 的实验结构；没有可用实验结构时，使用同一 KEGG/UniProt 蛋白的
  AlphaFold 预测模型。
- **复合物**：同一 PDB 中的不同亚基按链分别渲染，避免多张卡共用一张完整
  复合物图。

当前全部 1,253 张 N、R、SR、SSR 与 UR 卡都有各自的独立结构图：

- **138 张**使用 128 个不同的 RCSB 实验 PDB entry；复合物按 `DBREF/DBREF1`
  中的
  UniProt 自动选择一个或多个对应链，生成各卡的独立图片。
- **1,115 张**没有合适的实验结构，使用各自不同的精确 UniProt AlphaFold
  模型，并在
  `data/structures/variant-manifest.json` 中标记为 `prediction`。

两种来源不会混称。AlphaFold 是预测模型，不是实验测定的原始蛋白结构。

所有档位均不再共享同一张蛋白结构图。少数短肽或膜蛋白的 AlphaFold 全局
pLDDT 较低，这是预测置信度，不代表使用了其他蛋白的结构。

## 游戏指标说明

- 知名度是经典研究锚点与 KEGG 注释共同构成的游戏化代理分数，不代表真实
  网页搜索量或论文引用数。
- 雷达属性（催化力、调控力、连接度、分子功能核心度、结构复杂度、
  功能显著度）是为卡牌玩法派生出的指标。**它们不是表达量、丰度或实验测得
  的生物学数值。**
- 图鉴中的“知名度”排序使用独立的 `fame` 字段；雷达使用“分子功能核心度”。

## 重建与检查

```bash
# 从本地缓存重建 KEGG 卡池
npm run build:pool

# 检查蛋白数量、通路、稀有度、属性、摘要和全部 1,253 张结构映射
npm run check

# 下载/补齐 AlphaFold 元数据和 PDB
npm run fetch:structures

# 重建 RCSB / AlphaFold 结构清单
npm run fetch:variants

# 增量渲染缺失或需要验证的结构卡面
node scripts/render-protein-cards.mjs --structures

# 强制重渲染全池结构卡面
node scripts/render-protein-cards.mjs --structures --force
```

KEGG、UniProt、RCSB PDB 和 AlphaFold 的原始缓存保存在
`data/kegg/` 与 `data/structures/` 下；浏览器实际只加载
`assets/protein-cards/structures/*.webp`。

## 相关文件

- `data/cards.json`：卡池、通路和排名。
- `data/sr.json`：六项游戏属性和标签。
- `data/source.json`：数据来源、通路统计和指标口径。
- `data/structures/variant-manifest.json`：每张结构卡的 PDB/AlphaFold
  来源、匹配方式、链和预测置信度。
- `data/structures/variant-map.json`：卡 ID 到卡图的映射。
- `test-artifacts/`：桌面和手机浏览器测试截图。
