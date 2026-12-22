import React, { useRef, useEffect, useState } from 'react';
import { motion, useScroll, useSpring, useTransform, useMotionValue, useReducedMotion, animate } from 'framer-motion';

export const LUXURY_EASE = [0.22, 1, 0.36, 1];
export const LUXURY_SPRING = { type: 'spring', stiffness: 320, damping: 28, mass: 0.8 };

export function ScrollProgressBar() {
  const { scrollYProgress } = useScroll();
  const scaleX = useSpring(scrollYProgress, {
    stiffness: 220,
    damping: 32,
    restDelta: 0.001
  });
  return (
    <motion.div
      aria-hidden="true"
      className="tq-scroll-progress"
      style={{ scaleX }}
    />
  );
}

export function ParallaxImage({ src, alt, offset = 18, className = '', imgProps = {} }) {
  const ref = useRef(null);
  const reduced = useReducedMotion();
  const { scrollYProgress } = useScroll({
    target: ref,
    offset: ['start end', 'end start']
  });
  const y = useTransform(scrollYProgress, [0, 1], [-offset, offset]);
  return (
    <div ref={ref} className={className}>
      <motion.img
        src={src}
        alt={alt}
        style={{
          y: reduced ? 0 : y,
          scale: reduced ? 1 : 1.08,
          willChange: reduced ? undefined : 'transform',
          width: '100%',
          height: '100%',
          objectFit: 'cover',
          display: 'block'
        }}
        {...imgProps}
      />
    </div>
  );
}

export function AnimatedNumber({ value, prefix = '', suffix = '', format = 'en-IN', duration = 0.45 }) {
  const numeric = Number(value) || 0;
  const [display, setDisplay] = useState(numeric);
  const prevRef = useRef(numeric);

  useEffect(() => {
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced || prevRef.current === numeric) {
      prevRef.current = numeric;
      setDisplay(numeric);
      return;
    }
    const controls = animate(prevRef.current, numeric, {
      duration,
      ease: LUXURY_EASE,
      onUpdate: (latest) => setDisplay(Math.round(latest))
    });
    prevRef.current = numeric;
    return () => controls.stop();
  }, [numeric, duration]);

  return (
    <>
      {prefix}
      {display.toLocaleString(format)}
      {suffix}
    </>
  );
}

export function Reveal({ children, delay = 0, y = 12, className = '', style }) {
  return (
    <motion.div
      className={className}
      style={style}
      initial={{ opacity: 0, y }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, amount: 'some' }}
      transition={{ duration: 0.42, delay, ease: LUXURY_EASE }}
    >
      {children}
    </motion.div>
  );
}

export function StaggerGrid({ children, className = '', style, delay = 0 }) {
  return (
    <motion.div
      className={className}
      style={style}
      initial="hidden"
      whileInView="visible"
      viewport={{ once: true, amount: 'some' }}
      variants={{
        hidden: {},
        visible: { transition: { staggerChildren: 0.05, delayChildren: delay } }
      }}
    >
      {children}
    </motion.div>
  );
}

export function StaggerItem({ children, className = '', style }) {
  return (
    <motion.div
      className={className}
      style={style}
      variants={{
        hidden: { opacity: 0, y: 14 },
        visible: { opacity: 1, y: 0, transition: { duration: 0.42, ease: LUXURY_EASE } }
      }}
    >
      {children}
    </motion.div>
  );
}

/**
 * Lightweight 60fps 3D perspective tilt + champagne specular glare.
 * Automatically disables on touch/coarse pointers and reduced-motion.
 */
export function TiltSurface({ children, className = '', style, maxTilt = 4, glareOpacity = 0.14 }) {
  const reduced = useReducedMotion();
  const glareRef = useRef(null);
  const mx = useMotionValue(0);
  const my = useMotionValue(0);

  const rotateX = useSpring(useTransform(my, [-0.5, 0.5], [maxTilt, -maxTilt]), {
    stiffness: 220,
    damping: 26,
    mass: 0.6
  });
  const rotateY = useSpring(useTransform(mx, [-0.5, 0.5], [-maxTilt, maxTilt]), {
    stiffness: 220,
    damping: 26,
    mass: 0.6
  });

  const isCoarse =
    typeof window !== 'undefined' &&
    window.matchMedia?.('(pointer: coarse)').matches;

  if (reduced || isCoarse) {
    return (
      <div className={className} style={style}>
        {children}
      </div>
    );
  }

  const handleMove = (e) => {
    const rect = e.currentTarget.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const nx = (e.clientX - rect.left) / rect.width - 0.5;
    const ny = (e.clientY - rect.top) / rect.height - 0.5;
    mx.set(nx);
    my.set(ny);
    if (glareRef.current) {
      const gx = Math.round((nx + 0.5) * 100);
      const gy = Math.round((ny + 0.5) * 100);
      glareRef.current.style.opacity = '1';
      glareRef.current.style.background = `radial-gradient(280px circle at ${gx}% ${gy}%, rgba(235, 212, 162, ${glareOpacity}), transparent 65%)`;
    }
  };

  const handleLeave = () => {
    mx.set(0);
    my.set(0);
    if (glareRef.current) {
      glareRef.current.style.opacity = '0';
    }
  };

  return (
    <motion.div
      className={className}
      onMouseMove={handleMove}
      onMouseLeave={handleLeave}
      style={{
        ...style,
        transformPerspective: 1100,
        transformStyle: 'preserve-3d',
        rotateX,
        rotateY,
        position: 'relative'
      }}
    >
      {children}
      <div
        ref={glareRef}
        aria-hidden="true"
        className="tq-tilt-glare"
        style={{ opacity: 0 }}
      />
    </motion.div>
  );
}
