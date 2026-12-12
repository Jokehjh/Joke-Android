import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { readReducedMotion } from '../../stores/useMotionSettingsStore';
import '../../styles/welcomeSplash.css';

// src/components/welcome/WelcomeSplash.tsx
// 第一次打开、以及每次版本号变了（覆盖安装）时出现的开屏：
// 背景是模糊流动的湖水，八道透明水流从四面八方聚到正中间，收成图标；
// 图标落定后名字、说明、按钮依次浮现。点「开始体验」才从中间生成水圈，
// 一圈水波向外扩散后进入应用——不点就停在这里，不会自己走。

const STORAGE_KEY = 'huanhu.welcome.version';
// 和 welcomeSplash.css 里的时长对齐：水圈 60ms 后起、760ms 铺满，接着整层淡出 200ms。
const RING_DELAY_MS = 60;
const RING_MS = 760;
const FADE_OUT_MS = 200;

type Phase = 'enter' | 'leaving' | 'fading' | 'gone';

/** 关键文字颜色直接写在元素上，避免被主题变量或系统强制配色冲淡。 */
const INK = '#eafcff';
const INK_SOFT = '#b8d9e6';
const INK_FAINT = 'rgba(184, 217, 230, 0.62)';

export const WelcomeSplash: React.FC = () => {
    const { t } = useTranslation();
    const [phase, setPhase] = useState<Phase>(() => {
        // 版本没变过就当作已经看过：老用户升级前不该每次冷启动都停在这一页。
        try {
            return localStorage.getItem(STORAGE_KEY) === __APP_VERSION__ ? 'gone' : 'enter';
        } catch {
            return 'enter';
        }
    });
    const reduced = useRef(false);
    const timers = useRef<number[]>([]);
    const cta = useRef<HTMLButtonElement | null>(null);

    useEffect(() => {
        reduced.current = readReducedMotion('uiMicroMotion');
        return () => {
            timers.current.forEach(id => window.clearTimeout(id));
            timers.current = [];
        };
    }, []);

    const finish = useCallback(() => {
        try {
            localStorage.setItem(STORAGE_KEY, __APP_VERSION__);
        } catch { /* 存不进去就下次再看一遍，不算错 */ }
        setPhase('gone');
    }, []);

    // 自己写一套「按下收、松手弹」：全局那套是按 0.938 缩一下，这里想要更明显的果冻感。
    const pressDown = useCallback(() => {
        const el = cta.current;
        if (!el) return;
        el.classList.remove('is-pop');
        el.classList.add('is-press');
    }, []);

    const pressUp = useCallback(() => {
        const el = cta.current;
        if (!el || !el.classList.contains('is-press')) return;
        el.classList.remove('is-press');
        el.classList.add('is-pop');
    }, []);

    const start = useCallback(() => {
        // 先记下这一版已经看过：动画途中被系统杀掉也不会再弹一遍。
        try {
            localStorage.setItem(STORAGE_KEY, __APP_VERSION__);
        } catch { /* 存不进去就下次再看一遍，不算错 */ }
        setPhase('leaving');
        // 收尾交给 leaving 那套过渡，别让回弹动画和它抢 transform。
        cta.current?.classList.remove('is-press', 'is-pop');
        if (reduced.current) {
            timers.current.push(window.setTimeout(finish, 240));
            return;
        }
        // 水圈扩散到边缘以后整层再淡淡退掉，让下面的界面浮上来，而不是硬切。
        timers.current.push(window.setTimeout(() => setPhase('fading'), RING_DELAY_MS + RING_MS * 0.78));
        timers.current.push(window.setTimeout(finish, RING_DELAY_MS + RING_MS + FADE_OUT_MS));
    }, [finish]);

    if (phase === 'gone') return null;

    return (
        <div
            className={`jk-welcome${phase === 'leaving' ? ' is-leaving' : ''}${phase === 'fading' ? ' is-fading' : ''}${reduced.current ? ' is-quiet' : ''}`}
            role="dialog"
            aria-modal="true"
            aria-label={t('welcome.title')}
            style={{ backgroundColor: '#04121b', color: INK }}
        >
            {/* 背景：模糊流动的湖水，几道缓慢横移的水带 + 一层低透明水纹 */}
            <div className="jk-welcome-bg" aria-hidden>
                <span className="hh-flow is-a" />
                <span className="hh-flow is-b" />
                <span className="hh-flow is-c" />
                <span className="hh-flow is-d" />
                <span className="hh-grain" />
            </div>

            {/* 汇聚：八道透明水流从四周收向中心，外加两圈收缩的水涡 */}
            <div className="hh-converge" aria-hidden>
                {[0, 45, 90, 135, 180, 225, 270, 315].map((angle, index) => (
                    <i key={angle} style={{ ['--a' as string]: `${angle}deg`, animationDelay: `${index * 40}ms` }} />
                ))}
                <span className="hh-vortex" />
                <span className="hh-vortex is-late" />
            </div>

            <div className="jk-welcome-body">
                <div className="jk-welcome-icon">
                    <span className="jk-welcome-halo" aria-hidden />
                    <img src="/huanhu-icon.png" alt="" draggable={false} />
                </div>
                <h1 className="jk-welcome-title" style={{ color: INK }}>幻湖</h1>
                <p className="jk-welcome-tagline" style={{ color: INK_SOFT }}>{t('welcome.tagline')}</p>
            </div>

            <div className="jk-welcome-foot">
                <button
                    ref={cta}
                    type="button"
                    className="jk-welcome-cta"
                    data-jk-press="none"
                    style={{ color: INK }}
                    onPointerDown={pressDown}
                    onPointerUp={pressUp}
                    onPointerCancel={pressUp}
                    onPointerLeave={pressUp}
                    onAnimationEnd={(event) => {
                        if (event.animationName === 'hh-welcome-cta-pop') cta.current?.classList.remove('is-pop');
                    }}
                    onClick={start}
                >
                    <span className="jk-welcome-cta-label">{t('welcome.start')}</span>
                </button>
                <p className="jk-welcome-version" style={{ color: INK_FAINT }}>v{__APP_VERSION__}</p>
            </div>

            {/* 点下去才生成水圈：两圈透明水波从中间荡开，吃掉整页后进软件 */}
            {phase !== 'enter' && !reduced.current ? (
                <div className="hh-burst" aria-hidden>
                    <span className="hh-ring is-one" />
                    <span className="hh-ring is-two" />
                    <span className="hh-fill" />
                </div>
            ) : null}
        </div>
    );
};