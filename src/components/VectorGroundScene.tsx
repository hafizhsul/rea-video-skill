import { motion, useScroll, useTransform } from 'motion/react';
import { useState } from 'react';
import { ASSET_PATHS } from '../data/presets';

/**
 * Semi-realistic illustrated vector meadow horizon anchored at the bottom of the page.
 * Blends seamlessly into the continuous daylight sky above with gentle scroll parallax,
 * drifting atmospheric mist/clouds, and subtle swaying foreground wildflower accents.
 */
export function VectorGroundScene() {
  const [imgFailed, setImgFailed] = useState(false);
  const { scrollYProgress } = useScroll();

  // Gentle compositor-only depth parallax as the user approaches the meadow horizon
  const landscapeY = useTransform(scrollYProgress, [0, 1], [24, 0]);
  const foregroundY = useTransform(scrollYProgress, [0, 1], [38, 0]);

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none select-none absolute inset-x-0 bottom-0 h-[500px] sm:h-[600px] lg:h-[700px] z-0 overflow-hidden sky-ground-mask"
    >
      {/* Soft drifting sunlit horizon mist behind the distant ridges */}
      <div className="absolute inset-x-0 top-6 h-[42%] overflow-hidden opacity-60">
        <svg
          viewBox="0 0 1440 240"
          preserveAspectRatio="xMidYMax slice"
          className="w-full h-full"
          fill="none"
        >
          <defs>
            <linearGradient id="sr-mist-glow" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.65" />
              <stop offset="100%" stopColor="#D7EEFD" stopOpacity="0" />
            </linearGradient>
          </defs>
          <g className="animate-cloud-drift-slow">
            <path
              d="M60 155c0-18 15-32 34-32 6-22 26-38 50-38 27 0 49 20 52 46 16 2 28 15 28 30 0 16-14 29-31 29H92c-18 0-32-13-32-35z"
              fill="url(#sr-mist-glow)"
            />
            <path
              d="M1040 132c0-16 13-29 30-29 7-23 28-40 54-40 28 0 51 20 55 46 19 3 33 18 33 36 0 20-16 35-36 35h-104c-18 0-32-14-32-48z"
              fill="url(#sr-mist-glow)"
            />
          </g>
        </svg>
      </div>

      {/* Semi-realistic vector meadow landscape with subtle scroll parallax & gentle air breath */}
      <motion.div
        style={{ y: landscapeY }}
        className="absolute inset-x-0 -top-4 -bottom-10 overflow-hidden"
      >
        {imgFailed ? (
          /* Stylized multi-hill vector fallback if artwork fails to load */
          <svg
            viewBox="0 0 1440 500"
            preserveAspectRatio="none"
            className="w-full h-full"
            fill="none"
          >
            <defs>
              <linearGradient id="sr-fb-far" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#9ED2B8" />
                <stop offset="100%" stopColor="#69AC78" />
              </linearGradient>
              <linearGradient id="sr-fb-near" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#75BF63" />
                <stop offset="50%" stopColor="#469249" />
                <stop offset="100%" stopColor="#2A6836" />
              </linearGradient>
            </defs>
            <path
              d="M0 205 C260 140, 560 198, 860 162 C1120 130, 1300 156, 1440 185 L1440 500 L0 500 Z"
              fill="url(#sr-fb-far)"
            />
            <path
              d="M0 260 C310 210, 620 295, 960 238 C1180 202, 1330 225, 1440 250 L1440 500 L0 500 Z"
              fill="url(#sr-fb-near)"
            />
          </svg>
        ) : (
          <img
            src={ASSET_PATHS.semiRealisticVectorGround}
            alt=""
            referrerPolicy="no-referrer"
            onError={() => setImgFailed(true)}
            className="w-full h-full object-cover object-bottom animate-sky-pan"
          />
        )}
      </motion.div>

      {/* Delicate foreground swaying botanical grass & wildflower blades at bottom edges */}
      <motion.div
        style={{ y: foregroundY }}
        className="absolute inset-x-0 bottom-0 h-[165px] overflow-hidden opacity-90"
      >
        <svg
          viewBox="0 0 1440 165"
          preserveAspectRatio="xMidYMax slice"
          className="w-full h-full"
          fill="none"
        >
          {/* Left botanical grass & daisy cluster */}
          <g className="animate-breeze-mid" style={{ transformOrigin: '62px 165px' }}>
            <path d="M54 165 Q42 124 28 96" stroke="#2D6931" strokeWidth="3.2" strokeLinecap="round" />
            <path d="M64 165 Q60 118 68 82" stroke="#3F863E" strokeWidth="2.8" strokeLinecap="round" />
            <path d="M74 165 Q86 128 102 104" stroke="#2D6931" strokeWidth="2.6" strokeLinecap="round" />
            <circle cx="68" cy="80" r="5" fill="#FFFDF5" />
            <circle cx="68" cy="80" r="2.2" fill="#EBB844" />
            <circle cx="28" cy="94" r="4.2" fill="#F8E2A6" />
            <circle cx="28" cy="94" r="1.8" fill="#D59234" />
          </g>

          <g className="animate-breeze-fast" style={{ transformOrigin: '148px 165px' }}>
            <path d="M142 165 Q134 134 126 112" stroke="#397B3A" strokeWidth="2.4" strokeLinecap="round" />
            <path d="M154 165 Q158 130 166 106" stroke="#4F9748" strokeWidth="2.4" strokeLinecap="round" />
            <circle cx="166" cy="104" r="4" fill="#FFFDF5" />
            <circle cx="166" cy="104" r="1.7" fill="#EBB844" />
          </g>

          {/* Right botanical grass & wildflower cluster */}
          <g className="animate-breeze-mid" style={{ transformOrigin: '1365px 165px' }}>
            <path d="M1354 165 Q1342 126 1326 100" stroke="#2D6931" strokeWidth="2.8" strokeLinecap="round" />
            <path d="M1368 165 Q1372 118 1380 84" stroke="#458D42" strokeWidth="3" strokeLinecap="round" />
            <path d="M1382 165 Q1396 128 1412 104" stroke="#2D6931" strokeWidth="2.8" strokeLinecap="round" />
            <circle cx="1380" cy="82" r="5" fill="#FFFDF5" />
            <circle cx="1380" cy="82" r="2.2" fill="#EBB844" />
            <circle cx="1412" cy="102" r="4.4" fill="#F8E2A6" />
            <circle cx="1412" cy="102" r="1.8" fill="#D59234" />
          </g>

          <g className="animate-breeze-fast" style={{ transformOrigin: '1280px 165px' }}>
            <path d="M1274 165 Q1268 134 1260 112" stroke="#397B3A" strokeWidth="2.4" strokeLinecap="round" />
            <path d="M1288 165 Q1292 132 1300 108" stroke="#4F9748" strokeWidth="2.4" strokeLinecap="round" />
            <circle cx="1260" cy="110" r="3.8" fill="#FFFDF5" />
            <circle cx="1260" cy="110" r="1.6" fill="#EBB844" />
          </g>
        </svg>
      </motion.div>
    </div>
  );
}
