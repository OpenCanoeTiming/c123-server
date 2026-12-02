/**
 * Tests for XmlSourceMode and related functionality (the detector's own tests moved to src/onsite/__tests__/canoe123-config.test.ts, #457)
 */

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { AppSettingsManager, resetAppSettings } from '../AppSettings.js';
import type { XmlSourceMode } from '../types.js';

describe('XmlSourceMode', () => {
  describe('AppSettingsManager.setXmlSourceMode', () => {
    let tempDir: string;
    let settingsManager: AppSettingsManager;

    beforeEach(() => {
      resetAppSettings();
      tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'c123-test-'));
      // Create a new instance with mocked path
      settingsManager = new AppSettingsManager();
      // Override the settings path
      (settingsManager as unknown as { settingsPath: string }).settingsPath = path.join(
        tempDir,
        'settings.json'
      );
    });

    afterEach(() => {
      resetAppSettings();
      fs.rmSync(tempDir, { recursive: true, force: true });
    });

    it('should set mode to auto-offline', () => {
      settingsManager.setXmlSourceMode('auto-offline');
      const settings = settingsManager.get();

      expect(settings.xmlSourceMode).toBe('auto-offline');
      expect(settings.xmlAutoDetect).toBe(true);
    });

    it('should set mode to auto-main', () => {
      settingsManager.setXmlSourceMode('auto-main');
      const settings = settingsManager.get();

      expect(settings.xmlSourceMode).toBe('auto-main');
      expect(settings.xmlAutoDetect).toBe(true);
    });

    it('should set mode to manual', () => {
      // First set an auto mode
      settingsManager.setXmlSourceMode('auto-offline');
      // Then switch to manual
      settingsManager.setXmlSourceMode('manual');
      const settings = settingsManager.get();

      expect(settings.xmlSourceMode).toBe('manual');
      expect(settings.xmlAutoDetect).toBe(false);
    });

    it('should clear manual path when switching to auto mode', () => {
      // Set manual path first
      settingsManager.setXmlPath('/some/path.xml');
      expect(settingsManager.get().xmlPath).toBe('/some/path.xml');

      // Switch to auto mode
      settingsManager.setXmlSourceMode('auto-offline');
      expect(settingsManager.get().xmlPath).toBeUndefined();
    });

    it('should return correct mode from getXmlSourceMode', () => {
      settingsManager.setXmlSourceMode('auto-main');
      expect(settingsManager.getXmlSourceMode()).toBe('auto-main');

      settingsManager.setXmlSourceMode('auto-offline');
      expect(settingsManager.getXmlSourceMode()).toBe('auto-offline');

      settingsManager.setXmlSourceMode('manual');
      expect(settingsManager.getXmlSourceMode()).toBe('manual');
    });
  });

  describe('AppSettingsManager.setXmlPath', () => {
    let tempDir: string;
    let settingsManager: AppSettingsManager;

    beforeEach(() => {
      resetAppSettings();
      tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'c123-test-'));
      settingsManager = new AppSettingsManager();
      (settingsManager as unknown as { settingsPath: string }).settingsPath = path.join(
        tempDir,
        'settings.json'
      );
    });

    afterEach(() => {
      resetAppSettings();
      fs.rmSync(tempDir, { recursive: true, force: true });
    });

    it('should set mode to manual when setting path', () => {
      settingsManager.setXmlPath('/some/path.xml');
      const settings = settingsManager.get();

      expect(settings.xmlPath).toBe('/some/path.xml');
      expect(settings.xmlSourceMode).toBe('manual');
      expect(settings.xmlAutoDetect).toBe(false);
    });
  });

  describe('Valid XmlSourceMode values', () => {
    it('should accept all valid mode values', () => {
      const validModes: XmlSourceMode[] = ['auto-main', 'auto-offline', 'manual'];

      for (const mode of validModes) {
        expect(typeof mode).toBe('string');
      }
    });
  });

  describe('AppSettingsManager.eventNameOverride', () => {
    let tempDir: string;
    let settingsManager: AppSettingsManager;

    beforeEach(() => {
      resetAppSettings();
      tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'c123-test-'));
      settingsManager = new AppSettingsManager();
      (settingsManager as unknown as { settingsPath: string }).settingsPath = path.join(
        tempDir,
        'settings.json'
      );
    });

    afterEach(() => {
      resetAppSettings();
      fs.rmSync(tempDir, { recursive: true, force: true });
    });

    it('should return undefined by default', () => {
      expect(settingsManager.getEventNameOverride()).toBeUndefined();
    });

    it('should set and get event name override', () => {
      settingsManager.setEventNameOverride('Test Event 2025');
      expect(settingsManager.getEventNameOverride()).toBe('Test Event 2025');
    });

    it('should persist event name override', () => {
      settingsManager.setEventNameOverride('Persistent Event');

      // Create a new instance and load
      const newManager = new AppSettingsManager();
      (newManager as unknown as { settingsPath: string }).settingsPath = path.join(
        tempDir,
        'settings.json'
      );
      newManager.load();

      expect(newManager.getEventNameOverride()).toBe('Persistent Event');
    });

    it('should clear event name override with undefined', () => {
      settingsManager.setEventNameOverride('Some Event');
      expect(settingsManager.getEventNameOverride()).toBe('Some Event');

      settingsManager.setEventNameOverride(undefined);
      expect(settingsManager.getEventNameOverride()).toBeUndefined();
    });

    it('should clear event name override with empty string', () => {
      settingsManager.setEventNameOverride('Some Event');
      settingsManager.setEventNameOverride('');
      expect(settingsManager.getEventNameOverride()).toBeUndefined();
    });

    it('should clear event name override with clearEventNameOverride', () => {
      settingsManager.setEventNameOverride('Some Event');
      settingsManager.clearEventNameOverride();
      expect(settingsManager.getEventNameOverride()).toBeUndefined();
    });
  });
});
