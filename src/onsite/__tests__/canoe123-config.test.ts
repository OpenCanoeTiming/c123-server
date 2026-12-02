/**
 * The detector of Canoe123's own user configuration (#457: moved from src/config/WindowsConfigDetector.ts with these tests). Its real-file test on
 * Windows is canoe123-config.real.test.ts.
 */

import { describe, it, expect } from 'vitest';
import { WindowsConfigDetector } from '../canoe123-config.js';

describe('XmlSourceMode', () => {
  describe('WindowsConfigDetector.detectByMode', () => {
    it('should return error for manual mode', () => {
      const detector = new WindowsConfigDetector();
      const result = detector.detectByMode('manual');

      expect(result.path).toBeNull();
      expect(result.source).toBeNull();
      expect(result.exists).toBe(false);
      expect(result.error).toBe('Manual mode - no autodetection');
    });

    it('should return error for auto modes on non-Windows', () => {
      // This test only runs on non-Windows
      if (process.platform === 'win32') {
        return;
      }

      const detector = new WindowsConfigDetector();

      const resultMain = detector.detectByMode('auto-main');
      expect(resultMain.error).toBe('Autodetection is only available on Windows');

      const resultOffline = detector.detectByMode('auto-offline');
      expect(resultOffline.error).toBe('Autodetection is only available on Windows');
    });
  });

  describe('WindowsConfigDetector.getAvailablePaths', () => {
    it('should return error for non-Windows platform', () => {
      if (process.platform === 'win32') {
        return;
      }

      const detector = new WindowsConfigDetector();
      const result = detector.getAvailablePaths();

      expect(result.main.path).toBeNull();
      expect(result.main.exists).toBe(false);
      expect(result.offline.path).toBeNull();
      expect(result.offline.exists).toBe(false);
      expect(result.error).toBe('Autodetection is only available on Windows');
    });

    it('should return both main and offline paths structure', () => {
      const detector = new WindowsConfigDetector();
      const result = detector.getAvailablePaths();

      // Structure should always be present
      expect(result).toHaveProperty('main');
      expect(result).toHaveProperty('offline');
      expect(result.main).toHaveProperty('path');
      expect(result.main).toHaveProperty('exists');
      expect(result.offline).toHaveProperty('path');
      expect(result.offline).toHaveProperty('exists');
    });
  });
});
