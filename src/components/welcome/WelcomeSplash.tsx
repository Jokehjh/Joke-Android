import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { readReducedMotion } from '../../stores/useMotionSettingsStore';
import '../../styles/welcomeSplash.css';

// src/components/welcome/WelcomeSplash.tsx
// 第一次打开、以及每次版本号变了（覆盖安装）时出现的开屏：图标从侧边弹到中间，
// 名字和一行说明跟上，底部一颗「开始体验」。点了以后字先淡掉，再从屏幕中间扩散一圈波纹，
// 波纹铺满就撤掉这层，底下就是应用本身。

const STORAGE_KEY = 'joke.welcome.version';
// 和 welcomeSplash.css 里的时长对齐：波纹 140ms 后起、620ms 铺满，接着整层淡出 220ms。
const RIPPLE_DELAY_MS = 200;
const RIPPLE_MS = 560;
const FADE_OUT_MS = 220;

type Phase = 'enter' | 'leaving' | 'fading' | 'gone';

const JokeMark: React.FC = () => (
    <svg viewBox="0 0 512 512" width="100%" height="100%" aria-hidden>
        <defs>
            <linearGradient id="jk-welcome-mark" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0" stopColor="#2b1a3d" />
                <stop offset="1" stopColor="#0b0610" />
            </linearGradient>
        </defs>
        <rect width="512" height="512" rx="112" fill="url(#jk-welcome-mark)" />
        <path d="M150 132 h96 v212 a96 96 0 0 0 96 96 h76 v84 h-84 a180 180 0 0 1 -184 -184 z" fill="#f4ecff" opacity="0.94" />
        <circle cx="330" cy="160" r="26" fill="#b98cff" />
    </svg>
);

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
        // 波纹铺满之后整层再淡淡退掉，让下面的界面浮上来，而不是硬切。
        timers.current.push(window.setTimeout(() => setPhase('fading'), RIPPLE_DELAY_MS + RIPPLE_MS));
        timers.current.push(window.setTimeout(finish, RIPPLE_DELAY_MS + RIPPLE_MS + FADE_OUT_MS));
    }, [finish]);

    if (phase === 'gone') return null;

    return (
        <div
            className={`jk-welcome${phase === 'leaving' ? ' is-leaving' : ''}${phase === 'fading' ? ' is-fading' : ''}${reduced.current ? ' is-quiet' : ''}`}
            role="dialog"
            aria-modal="true"
            aria-label={t('welcome.title')}
        >
            {/* 背景：白底上三团慢慢漂的紫/粉光，纯 CSS，不占动画帧以外的资源 */}
            <div className="jk-welcome-bg" aria-hidden>
                <span className="jk-welcome-blob is-a" />
                <span className="jk-welcome-blob is-b" />
                <span className="jk-welcome-blob is-c" />
            </div>

            <div className="jk-welcome-body">
                <div className="jk-welcome-icon">
                    <span className="jk-welcome-halo" aria-hidden />
                    <JokeMark />
                </div>
                <h1 className="jk-welcome-title">Joke</h1>
                <p className="jk-welcome-tagline">{t('welcome.tagline')}</p>
            </div>

            <div className="jk-welcome-foot">
                <button
                    ref={cta}
                    type="button"
                    className="jk-welcome-cta"
                    data-jk-press="none"
                    onPointerDown={pressDown}
                    onPointerUp={pressUp}
                    onPointerCancel={pressUp}
                    onPointerLeave={pressUp}
                    onAnimationEnd={(event) => {
                        if (event.animationName === 'jk-welcome-cta-pop') cta.current?.classList.remove('is-pop');
                    }}
                    onClick={start}
                >
                    <span className="jk-welcome-cta-label">{t('welcome.start')}</span>
                </button>
                <p className="jk-welcome-version">v{__APP_VERSION__}</p>
            </div>

            {/* 波纹：从图标中心那一圈先荡开一层浅的，实色随后把整页吃掉 */}
            {phase !== 'enter' && !reduced.current ? (
                <>
                    <span className="jk-welcome-wave" aria-hidden />
                    <span className="jk-welcome-ripple" aria-hidden />
                </>
            ) : null}
        </div>
    );
};

export default WelcomeSplash;