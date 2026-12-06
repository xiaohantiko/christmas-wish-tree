# 圣诞星愿树

把照片挂上会旋转的粒子圣诞树，配上喜欢的音乐，再把它保存成一张会动的贺卡。[在线体验](https://hanluo25th.top/holidays/christmas-tree/)

![圣诞树上挂着六张冬日照片，树顶的星星和周围的粒子缓缓转动](docs/christmas-tree.gif)

## 在本机运行

需要 Python 3。在终端执行下面的命令，然后用浏览器打开 [localhost:8000](http://localhost:8000/)。

```sh
git clone https://github.com/xiaohantiko/christmas-wish-tree.git
cd christmas-wish-tree
python3 -m http.server 8000 --bind 127.0.0.1
```

项目使用原生 JavaScript 和 WebGL，可以直接把仓库目录放到静态网站服务器。字体、手势模型和 GIF 编码器都随仓库提供。

## 做一张自己的贺卡

1. 点「上传照片」或把图片拖进页面，最多可挂 30 张。第一次上传会换下示例照片。照片保存在当前浏览器中。
2. 拖动可旋转圣诞树，点击照片可放大。选「手势」并允许使用摄像头后，张开手掌能散开星河，握拳能重新聚成树。手势识别在设备上运行，需要通过 HTTPS 或 localhost 打开。
3. 点「音乐 → 本机选曲」选择配乐，再点播放试听。点「保存贺卡」可以下载 **4 秒循环 GIF**，或在支持录制的浏览器里导出 **约 6 秒的配乐视频**。GIF 为无声格式，视频按浏览器支持保存为 MP4 或 WebM。

要给自己的静态站设置一首默认音乐，把有权分享的音频放到项目目录中，例如 `songs/christmas.mp3`。在 `index.html` 的 `id="music-panel"` 元素上设置 `data-default-src="./songs/christmas.mp3"` 和 `data-default-name="圣诞配乐"`。访客仍然可以选择自己的歌曲。

## 源码入口

| 想修改的部分 | 文件 |
| --- | --- |
| 布局、按钮与外观 | [index.html](index.html)、[style.css](style.css) |
| 粒子树、星河与旋转交互 | [scene.js](scene.js)、[app.js](app.js) |
| 摄像头手势、照片相册、音乐 | [gestures.js](gestures.js)、[photos.js](photos.js)、[music.js](music.js) |
| 贺卡绘制与 GIF、视频导出 | [postcard.js](postcard.js)、[postcard-gif.js](postcard-gif.js)、[postcard-video.js](postcard-video.js) |

六张示例图是生成的冬日场景。第三方组件保留各自的许可和来源说明。[MediaPipe](vendor/mediapipe/NOTICE.txt) · [MediaPipe 许可](vendor/mediapipe/LICENSE.txt) · [gifenc 许可](vendor/gifenc/LICENSE.txt) · [Great Vibes 字体许可](fonts/OFL.txt)
