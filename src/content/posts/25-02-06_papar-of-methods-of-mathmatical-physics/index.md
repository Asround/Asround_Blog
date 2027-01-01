---
title: 数学物理方法试卷及解析
published: 2025-02-06
updated: 2027-01-01
pinned: false
description: 自己出的卷子.
tags: [数学, 数学物理方法, 试卷]
category: Learning Resource Sharing
licenseName: "CC BY-SA 4.0"
author: Asround
date: 2025-02-06
image: "./cover.jpg"
pubDate: 2025-02-06
draft: false
permalink: "paper-of-methods-of-mathmatical-physics"
---

# 数学物理方法试卷及解析

> 最早发布在知乎：[数学物理方法试卷及解析](https://zhuanlan.zhihu.com/p/18473861179)

## 文件提供

::github{repo="Asround/SCU-Methods-of-Mathematical-Physics-Exam"}

网页截图的清晰度不如直接阅读 PDF，建议有需要的读者直接前往 GitHub 开源仓库下载最新 PDF（已添加书签索引，使用 Acrobat 阅读体验最佳），或获取完整的 LaTeX 源码自行编译：

- **试卷 PDF**：[数物期末试卷.pdf](https://github.com/Asround/SCU-Methods-of-Mathematical-Physics-Exam/blob/main/exam/%E6%95%B0%E7%89%A9%E6%9C%9F%E6%9C%AB%E8%AF%95%E5%8D%B7.pdf)（2 页，A3 横向双栏）
- **解析 PDF**：[数物试卷解析.pdf](https://github.com/Asround/SCU-Methods-of-Mathematical-Physics-Exam/blob/main/solutions/%E6%95%B0%E7%89%A9%E8%AF%95%E5%8D%B7%E8%A7%A3%E6%9E%90.pdf)（12 页 / 24 栏，含全卷答案速查与详解）

如在题目或解析中发现错漏，欢迎直接在仓库的 [Issues](https://github.com/Asround/SCU-Methods-of-Mathematical-Physics-Exam/issues) 中反馈。

## 背景

笔者学习《数学物理方法》这门课程时收获了不少数学上的启发，同时也想在假期练习一下 LaTeX，于是结合自己对课程知识结构的理解，整理并自拟了这套练习卷及解析。

### 题目来源

- 老师上课 PPT 中的例题、作业题及其变式
- 部分仿照本班期末考试的题目
- 在网络上搜集整理的经典题目

### 注意

> **重要提示**：本卷试题结构、考试时间、出题风格以及分数设置等均与真实期末试卷迥异，仅为个人练习卷，希望不要产生误导。

试卷和解析的符号及用语习惯基本遵照任课老师的风格，在某些方面可能与主流教材略有不同：

1. 自然常数 `e` 全部采用正体（LaTeX 中写作 `\mathrm{e}`）。
2. 虚数单位 `i` 全部采用默认斜体（注：正体才是更符合学术规范的写法）。
3. 傅里叶变换和拉普拉斯变换的符号在试卷与解析中存在差异，这是使用的两套模板不同导致的，暂未统一，见谅。

初稿发布时仅做了简单校验，难免存在错漏。当前公开版本已将两套 LaTeX 工程模块化重构并开源，并由 **Google Gemini 4 Neon** 逐题全面审核校订，修正了初稿中的多处题干笔误、数学推导与答案错漏及排版问题。受限于个人水平，如仍有疏漏欢迎前往 GitHub 仓库提 Issue 指出（后期主要仍借助大模型核实）。

## 试卷

分数计算说明：

- 考虑到大家在不同板块上各有强弱，若「解答题」部分未能拿到高分，可以在「附加题」部分选择自己擅长的题目作答，以提升纸面分数。
- 同时参考学校强制及格线设计，避免严重偏科却依然通过考核的情况（例如完全不做数理方程部分的题目，仅靠复变函数与部分附加题拿到高分）。
- 笔者并没有较多赋分经验，也没有在解析中给出每个步骤的分值，不必过于严肃地对待分数问题，专心于题目本身即可。

基于模板：[如何用 LaTeX 出数学卷子？](https://www.zhihu.com/question/402111484) 中最高赞模板，自己做了部分修改。

![数学物理方法试卷第 1 页](index.assets/exam-paper-page-01.webp)

![数学物理方法试卷第 2 页](index.assets/exam-paper-page-02.webp)

附加题第 8 题来源：[请问这个定积分怎么求（可以用复变函数积分中的方法）？](https://www.zhihu.com/question/524839420)

## 答案和解析

使用了 `exam-zh` 的试卷模板（从页码可以看出），取消了边线等内容。

![数学物理方法答案与解析第 1–2 页](index.assets/solutions-pages-01-02.webp)

![数学物理方法答案与解析第 3–4 页](index.assets/solutions-pages-03-04.webp)

> 解析完整版共 12 页（24 栏），此处仅展示前两页预览，完整内容请前往文首 GitHub 仓库下载 PDF 阅读。

拓展延伸部分链接：[n倍角公式的推导「全网最详细版」](https://zhuanlan.zhihu.com/p/9209749788)（在 PDF 中按 `Ctrl + 左键` 也可直接跳转）。
