import React from 'react';
import { motion } from 'framer-motion';

export const LUXURY_EASE = [0.22, 1, 0.36, 1];
export const LUXURY_SPRING = { type: 'spring', stiffness: 320, damping: 28, mass: 0.8 };

export function Reveal({ children, delay = 0, y = 22, className = '', style }) {
  return (
    <motion.div
      className={className}
      style={style}
      initial={{ opacity: 0, y }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, amount: 'some' }}
      transition={{ duration: 0.62, delay, ease: LUXURY_EASE }}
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
        visible: { transition: { staggerChildren: 0.065, delayChildren: delay } }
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
        hidden: { opacity: 0, y: 18 },
        visible: { opacity: 1, y: 0, transition: { duration: 0.55, ease: LUXURY_EASE } }
      }}
    >
      {children}
    </motion.div>
  );
}
