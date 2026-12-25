// 浏览器、系统、设备识别；只保留大类，不存 User-Agent 原文
import { LRU } from './util.mjs';
const APPS = [[/wxwork/i, '企业微信'], [/MicroMessenger/i, '微信'], [/DingTalk/i, '钉钉'], [/Lark|Feishu/i, '飞书'], [/xhsdiscover|xiaohongshu/i, '小红书'], [/aweme|douyin/i, '抖音'], [/Weibo/i, '微博'], [/AlipayClient/i, '支付宝'], [/baiduboxapp/i, '百度 App'], [/\bQQ\//i, 'QQ'], [/NewsArticle/i, '今日头条'], [/BiliApp/i, '哔哩哔哩'], [/ZhihuHybrid|osee2unifiedRelease/i, '知乎']];
const BR = [[/Quark/i, '夸克'], [/UCBrowser|UCWEB|UBrowser/i, 'UC 浏览器'], [/MQQBrowser|QQBrowser/i, 'QQ 浏览器'], [/HuaweiBrowser|ArkWeb/i, '华为浏览器'], [/MiuiBrowser/i, '小米浏览器'], [/VivoBrowser/i, 'vivo 浏览器'], [/HeyTapBrowser/i, 'OPPO 浏览器'], [/SamsungBrowser/i, '三星浏览器'], [/360SE|360EE|QihooBrowser/i, '360 浏览器'], [/MetaSr|SogouMobileBrowser/i, '搜狗浏览器'], [/Edg(e|A|iOS)?\//, 'Edge'], [/OPR\/|Opera/, 'Opera'], [/Vivaldi/, 'Vivaldi'], [/YaBrowser/, 'Yandex'], [/Firefox|FxiOS/, 'Firefox'], [/Chrome|CriOS|Chromium/, 'Chrome'], [/Version\/.*Safari|iPhone|iPad/, 'Safari'], [/MSIE|Trident/, 'IE']];
const cache = new LRU(4000);
/** 应用内浏览器没有来源信息时，应用本身就是来源 */
export const APP_SOURCE = { 微信: '微信', 企业微信: '企业微信', 钉钉: '钉钉', 飞书: '飞书', 小红书: '小红书', 抖音: '抖音', 微博: '微博', QQ: 'QQ', 今日头条: '今日头条', 哔哩哔哩: '哔哩哔哩', 知乎: '知乎' };
export function parseUa(ua = '') {
  const c = cache.get(ua); if (c) return c;
  const browser = APPS.find(x => x[0].test(ua))?.[1] || BR.find(x => x[0].test(ua))?.[1] || '其他';
  const os = /HarmonyOS|OpenHarmony/i.test(ua) ? 'HarmonyOS' : /iPhone|iPod/.test(ua) ? 'iOS' : /iPad/.test(ua) ? 'iPadOS' : /Android/i.test(ua) ? 'Android' : /Windows/.test(ua) ? 'Windows' : /Mac OS X|Macintosh/.test(ua) ? 'macOS' : /CrOS/.test(ua) ? 'ChromeOS' : /Linux|X11/.test(ua) ? 'Linux' : '其他';
  const device = /iPad|Tablet|PlayBook/i.test(ua) || (/Android/i.test(ua) && !/Mobile/i.test(ua)) ? '平板' : /Mobi|iPhone|iPod|Android|HarmonyOS/i.test(ua) && !/PC;/.test(ua) ? '手机' : '电脑';
  return cache.set(ua, { browser, os, device });
}
