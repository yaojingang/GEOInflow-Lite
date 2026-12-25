# 第三方数据

运行时没有使用任何第三方代码库。以下数据文件随程序分发：

| 文件 | 来源 | 许可 |
|---|---|---|
| `assets/ip2region_v4.xdb`、`assets/ip2region_v6.xdb` | [ip2region](https://github.com/lionsoul2014/ip2region)，Copyright (c) 2015 Lionsoul | [Apache-2.0 或 MIT](https://github.com/lionsoul2014/ip2region/blob/master/LICENSE.md)，本项目按 MIT 分发 |
| `assets/ranges.json` | 各爬虫厂商公开发布的 IP 段，地址见文件内 `url` 字段 | 厂商公开信息 |
| `assets/crawlers.json` | 依据厂商官方文档与公开资料整理，每条标明依据 | 随本项目 |
| `assets/tz.json` | 由 IANA 时区数据库整理 | 公有领域 |
| `assets/geo-names.json` | 国家/地区、州省与城市的中文名称，人工整理 | 随本项目 |
| `public/js/atlas.js` 世界轮廓及点位 | [world-atlas 2.0.2](https://github.com/topojson/world-atlas) 的 Natural Earth 1:5000 万数据，小区域点位补自 1:1000 万数据和 [Google DSPL 地区坐标](https://github.com/google/dspl/blob/master/samples/google/canonical/countries.csv) | world-atlas 为 ISC，Google DSPL 为 BSD-3-Clause，见下文 |

产品思路参考了 [GEOInflow](https://github.com/yaojingang/GEOInflow)（MIT），指标口径参考了 Plausible、Umami、GoatCounter、Rybbit 与 Cloudflare 的公开文档。代码全部重新编写，没有复制这些项目的源码。

## ip2region 的 MIT 许可声明

Copyright (c) 2015 Lionsoul<chenxin619315@gmail.com>

> Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions: The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software. THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

## world-atlas 的 ISC 许可声明

```text
Copyright 2013-2019 Michael Bostock

Permission to use, copy, modify, and/or distribute this software for any purpose
with or without fee is hereby granted, provided that the above copyright notice
and this permission notice appear in all copies.

THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES WITH
REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF MERCHANTABILITY AND
FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR ANY SPECIAL, DIRECT,
INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES WHATSOEVER RESULTING FROM LOSS
OF USE, DATA OR PROFITS, WHETHER IN AN ACTION OF CONTRACT, NEGLIGENCE OR OTHER
TORTIOUS ACTION, ARISING OUT OF OR IN CONNECTION WITH THE USE OR PERFORMANCE OF
THIS SOFTWARE.
```

## Google DSPL 的 BSD 三条款许可声明

```text
Copyright 2018, Google Inc.
All rights reserved.

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions are
met:

   1. Redistributions of source code must retain the above copyright
      notice, this list of conditions and the following disclaimer.

   2. Redistributions in binary form must reproduce the above
      copyright notice, this list of conditions and the following
      disclaimer in the documentation and/or other materials provided
      with the distribution.

   3. Neither the name of Google Inc. nor the names of its
      contributors may be used to endorse or promote products derived
      from this software without specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS
"AS IS" AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT
LIMITED TO, THE IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR
A PARTICULAR PURPOSE ARE DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT
OWNER OR CONTRIBUTORS BE LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL,
SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT
LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES; LOSS OF USE,
DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND ON ANY
THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT
(INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE
OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
```
