import type { PaperShaderMount } from './paperShaderUniforms';

// src/utils/paperShaderFrameCap.ts
// paper-shaders 的自带帧循环是「每帧一次全屏 drawArrays」。做壁纸/氛围背景时它的动画速度常常只有
// 0.01–0.05（十几秒才挪完一个周期），60fps 里绝大多数帧和上一帧几乎一样，却仍然按屏幕分辨率清屏
// 再画一遍。手机上两个全屏层叠着跑，这一项就能吃掉一大截 GPU 预算，还会让首页在弱 GPU 上掉帧。
//
// 这里给 mount 的 render 裹一层节流：只在距上一次真正绘制超过 1/fps 时才画，其余帧只是把下一次
// 循环排上。速度很慢的背景用 30fps 肉眼看不出区别，绘制量直接减半；暂停/切页时仍然由库自己的
// setSpeed(0) 停下来。
//
// 返回的函数把 mount 还原成原来的 render，供 effect 清理时调用。

type ThrottledMount = PaperShaderMount & { render: (time: number) => void };

export const capPaperShaderFrameRate = (
    mount: PaperShaderMount | null | undefined,
    fps = 30,
): (() => void) => {
    if (!mount || fps <= 0) return () => {};
    const target = mount as ThrottledMount;
    const original = target.render;
    if (typeof original !== 'function') return () => {};
    const minDeltaMs = 1000 / fps - 0.5;
    let lastDrawAt = 0;
    let disposed = false;

    target.render = (time: number) => {
        if (disposed) return;
        if (lastDrawAt !== 0 && time - lastDrawAt < minDeltaMs) {
            // 跳过这一帧的绘制，但循环不能断：把下一帧继续排上。
            mount.requestRender();
            return;
        }
        lastDrawAt = time;
        original.call(mount, time);
    };

    return () => {
        disposed = true;
        target.render = original;
    };
};
