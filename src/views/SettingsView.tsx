import React, { useEffect, useMemo, useState } from 'react';
import {
  SubsonicClient,
  normalizeServerUrl,
  type PingResult,
  type StreamQuality,
  type SubsonicConfig,
} from '../api/subsonic';
import { Icon } from '../components/Icon';
import { useApp } from '../context/AppContext';
import { useSidecar } from '../context/SidecarContext';
import { WAVE_MODES, WAVE_RECENT_PRESETS, useWave } from '../context/WaveContext';
import { getDefaultConfig, syncDesktopServerConfig, type ThemeMode } from '../store/config';
import type { DesktopCacheStats, DesktopUpdaterState } from '../types/electron';
import { formatBytes, pluralizeRu } from '../utils/format';

export const SettingsView: React.FC = () => {
  const {
    config,
    client,
    theme,
    minimizeToTray,
    setTheme,
    setMinimizeToTray,
    updateConfig,
    resetConfig,
    navigate,
    pushToast,
  } = useApp();
  const { health, sidecarAvailable, sidecarError, refreshHealth } = useSidecar();
  const {
    mode: waveMode,
    excludeRecentHours: waveRecentHours,
    starting: waveStarting,
    selectMode: selectWaveMode,
    setExcludeRecentHours: setWaveRecentHours,
  } = useWave();
  const activeWaveModeMeta = useMemo(
    () => WAVE_MODES.find((item) => item.id === waveMode) ?? WAVE_MODES[0],
    [waveMode],
  );

  const initial = useMemo(() => config ?? getDefaultConfig(), [config]);
  const [serverUrl, setServerUrl] = useState(initial.serverUrl);
  const [accessSecret, setAccessSecret] = useState(initial.accessSecret);
  const [username, setUsername] = useState(initial.username);
  const [password, setPassword] = useState(initial.password);
  const [streamQuality, setStreamQuality] = useState<StreamQuality>(initial.streamQuality);

  const [showSecret, setShowSecret] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [testing, setTesting] = useState(false);
  const [pingResult, setPingResult] = useState<PingResult | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);
  const [cacheStats, setCacheStats] = useState<DesktopCacheStats | null>(null);
  const [clearingCache, setClearingCache] = useState(false);
  const [scanningLibrary, setScanningLibrary] = useState(false);
  const [checkingSidecar, setCheckingSidecar] = useState(false);
  const [updaterState, setUpdaterState] = useState<DesktopUpdaterState | null>(null);

  useEffect(() => {
    const cacheApi = window.myousic?.cache;
    if (!cacheApi) return;
    let active = true;
    void cacheApi.getStats().then((stats) => {
      if (active) setCacheStats(stats);
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const updaterApi = window.myousic?.updater;
    if (!updaterApi) return;
    let active = true;
    void updaterApi.getState().then((state) => {
      if (active) setUpdaterState(state);
    });
    const unsubscribe = updaterApi.onStatus((state) => {
      if (active) setUpdaterState(state);
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  const handleCheckUpdates = async () => {
    const updaterApi = window.myousic?.updater;
    if (!updaterApi) return;
    setUpdaterState((prev) =>
      prev ? { ...prev, status: 'checking', error: undefined } : prev,
    );
    const next = await updaterApi.checkForUpdates();
    setUpdaterState(next);
  };

  const handleClearCache = async () => {
    const cacheApi = window.myousic?.cache;
    if (!cacheApi) return;
    setClearingCache(true);
    try {
      const nextStats = await cacheApi.clear();
      setCacheStats(nextStats);
      pushToast({ message: 'Локальный кеш очищен', tone: 'ok' });
    } finally {
      setClearingCache(false);
    }
  };

  const handleStartScan = async () => {
    if (!client || scanningLibrary) return;
    setScanningLibrary(true);
    try {
      await client.startScan();
      pushToast({ message: 'Сканирование библиотеки запущено', tone: 'ok' });
    } catch (err) {
      pushToast({
        message: err instanceof Error ? err.message : 'Не удалось запустить сканирование',
        tone: 'danger',
      });
    } finally {
      setScanningLibrary(false);
    }
  };

  const isFirstSetup = !config;
  const osDark =
    typeof window !== 'undefined' &&
    window.matchMedia?.('(prefers-color-scheme: dark)').matches;

  const hasRequiredFields =
    serverUrl.trim().length > 0 && username.trim().length > 0 && password.length > 0;

  const buildDraftConfig = (): SubsonicConfig => ({
    serverUrl: normalizeServerUrl(serverUrl),
    accessSecret: accessSecret.trim(),
    username: username.trim(),
    password,
    streamQuality,
  });

  const validateDraft = (draft: SubsonicConfig): string | null => {
    if (!draft.serverUrl) return 'Укажите адрес сервера Navidrome';
    try {
      const parsed = new URL(draft.serverUrl);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        return 'Адрес сервера должен начинаться с http:// или https://';
      }
    } catch {
      return 'Некорректный адрес сервера';
    }
    if (!draft.username) return 'Укажите имя пользователя';
    if (!draft.password) return 'Укажите пароль';
    return null;
  };

  const syncNetworkHook = async (draft: SubsonicConfig) => {
    await syncDesktopServerConfig(draft);
  };

  const restoreSavedNetworkHook = async () => {
    await syncDesktopServerConfig(config);
  };

  const handleTestConnection = async () => {
    const draft = buildDraftConfig();
    const validationErr = validateDraft(draft);
    if (validationErr) {
      setFormError(validationErr);
      setPingResult(null);
      return;
    }

    setFormError(null);
    setTesting(true);
    setPingResult(null);
    try {
      await syncNetworkHook(draft);
      const testClient = new SubsonicClient(draft);
      const res = await testClient.ping();
      setPingResult(res);
    } finally {
      await restoreSavedNetworkHook();
      setTesting(false);
    }
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    const draft = buildDraftConfig();
    const validationErr = validateDraft(draft);
    if (validationErr) {
      setFormError(validationErr);
      return;
    }

    setFormError(null);
    setTesting(true);
    try {
      await syncNetworkHook(draft);
      const testClient = new SubsonicClient(draft);
      const res = await testClient.ping();
      setPingResult(res);
      if (!res.ok) {
        await restoreSavedNetworkHook();
        return;
      }
      updateConfig(draft, res);
      pushToast({ message: 'Настройки подключения сохранены', tone: 'ok' });
      navigate({ view: 'home' });
    } finally {
      setTesting(false);
    }
  };

  const handleSaveWithoutPing = () => {
    const draft = buildDraftConfig();
    const validationErr = validateDraft(draft);
    if (validationErr) {
      setFormError(validationErr);
      return;
    }
    setFormError(null);
    updateConfig(draft, pingResult);
    pushToast({ message: 'Настройки сохранены локально', tone: 'ok' });
    navigate({ view: 'home' });
  };

  return (
    <div className={`settings-shell ${isFirstSetup ? 'is-centered' : ''} enter`}>
      <div className="section-header">
        <div>
          <h1 className="page-title">Настройки</h1>
          <p className="meta" style={{ marginTop: 4 }}>
            Параметры подключения хранятся локально на этом устройстве
          </p>
        </div>
      </div>

      <form onSubmit={(e) => void handleSubmit(e)} noValidate>
        <section className="settings-section">
          <div className={isFirstSetup ? '' : 'settings-row'}>
            {!isFirstSetup && (
              <div className="settings-row-info">
                <h2 className="h3">Сервер Navidrome</h2>
                <p className="meta" style={{ fontSize: 13 }}>
                  Адрес библиотеки и учётные данные OpenSubsonic
                </p>
              </div>
            )}

            <div className="settings-row-control">
              <div className="field-group">
                <label className="caption" htmlFor="cfg-server-url">
                  Адрес сервера
                </label>
                <input
                  id="cfg-server-url"
                  className="field mono"
                  type="url"
                  autoComplete="url"
                  placeholder="https://music.example.com"
                  value={serverUrl}
                  onChange={(e) => setServerUrl(e.target.value)}
                  onBlur={() => setServerUrl((v) => normalizeServerUrl(v))}
                  required
                />
              </div>

              <div className="field-group">
                <label className="caption" htmlFor="cfg-access-secret">
                  Ключ доступа Cloudflare WAF
                </label>
                <div className="input-action-wrap">
                  <input
                    id="cfg-access-secret"
                    className="field mono"
                    type={showSecret ? 'text' : 'password'}
                    autoComplete="off"
                    placeholder="Опционально, если сервер закрыт WAF"
                    value={accessSecret}
                    onChange={(e) => setAccessSecret(e.target.value)}
                  />
                  <button
                    type="button"
                    className="password-toggle-btn"
                    aria-label={showSecret ? 'Скрыть ключ' : 'Показать ключ'}
                    onClick={() => setShowSecret((v) => !v)}
                  >
                    <Icon name={showSecret ? 'eye-off' : 'eye'} size={16} />
                  </button>
                </div>
              </div>

              <div className="settings-grid">
                <div className="field-group">
                  <label className="caption" htmlFor="cfg-username">
                    Имя пользователя
                  </label>
                  <input
                    id="cfg-username"
                    className="field"
                    type="text"
                    autoComplete="username"
                    placeholder="Логин Navidrome"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    required
                  />
                </div>

                <div className="field-group">
                  <label className="caption" htmlFor="cfg-password">
                    Пароль
                  </label>
                  <div className="input-action-wrap">
                    <input
                      id="cfg-password"
                      className="field"
                      type={showPassword ? 'text' : 'password'}
                      autoComplete="current-password"
                      placeholder="Пароль Navidrome"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      required
                    />
                    <button
                      type="button"
                      className="password-toggle-btn"
                      aria-label={showPassword ? 'Скрыть пароль' : 'Показать пароль'}
                      onClick={() => setShowPassword((v) => !v)}
                    >
                      <Icon name={showPassword ? 'eye-off' : 'eye'} size={16} />
                    </button>
                  </div>
                </div>
              </div>

              {formError && (
                <div className="alert" role="alert">
                  <span className="status-dot danger" />
                  <span>{formError}</span>
                </div>
              )}

              {pingResult && (
                <div className="alert" role="status">
                  <span className={`status-dot ${pingResult.ok ? 'ok' : 'danger'}`} />
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                    {pingResult.ok ? (
                      <>
                        <strong>Подключение установлено</strong>
                        <span className="meta" style={{ fontSize: 13 }}>
                          {[
                            pingResult.type ? pingResult.type : 'Navidrome',
                            pingResult.serverVersion ? `версия ${pingResult.serverVersion}` : null,
                            pingResult.version ? `OpenSubsonic ${pingResult.version}` : null,
                          ]
                            .filter(Boolean)
                            .join(', ')}
                        </span>
                      </>
                    ) : (
                      <>
                        <strong>Ошибка подключения</strong>
                        <span className="meta" style={{ fontSize: 13 }}>
                          {pingResult.error}
                        </span>
                      </>
                    )}
                  </div>
                </div>
              )}

              <div className="settings-actions">
                <button
                  type="submit"
                  className="btn btn-primary"
                  disabled={testing || !hasRequiredFields}
                >
                  {testing
                    ? 'Проверка...'
                    : isFirstSetup
                      ? 'Сохранить и подключиться'
                      : 'Сохранить настройки'}
                </button>

                <button
                  type="button"
                  className="btn-outline"
                  disabled={testing || !hasRequiredFields}
                  onClick={() => void handleTestConnection()}
                >
                  <Icon name="refresh" size={16} />
                  <span>Проверить</span>
                </button>

                {pingResult && !pingResult.ok && (
                  <button
                    type="button"
                    className="btn-ghost"
                    onClick={handleSaveWithoutPing}
                  >
                    Сохранить без проверки
                  </button>
                )}
              </div>
            </div>
          </div>
        </section>

        <section className="settings-section">
          <div className={isFirstSetup ? '' : 'settings-row'}>
            <div className="settings-row-info" style={isFirstSetup ? { marginBottom: 10 } : undefined}>
              <h2 className="h3">Качество звука</h2>
              <p className="meta" style={{ fontSize: 13 }}>
                Выбор потока для воспроизведения
              </p>
            </div>
            <div className="settings-row-control">
              <div className="toggle" role="group" aria-label="Качество звука">
                <button
                  type="button"
                  aria-pressed={streamQuality === 'raw'}
                  onClick={() => setStreamQuality('raw')}
                >
                  Оригинал (raw)
                </button>
                <button
                  type="button"
                  aria-pressed={streamQuality === 'opus128'}
                  onClick={() => setStreamQuality('opus128')}
                >
                  Экономия (opus 128k)
                </button>
              </div>
            </div>
          </div>
        </section>

        {!isFirstSetup && sidecarAvailable !== false && (
          <section className="settings-section">
            <div className="settings-row">
              <div className="settings-row-info">
                <h2 className="h3">Моя волна</h2>
                <p className="meta" style={{ fontSize: 13 }}>
                  Режим подбора треков и интервал защиты от повторов
                </p>
              </div>
              <div className="settings-row-control">
                <div className="field-group settings-wave-field">
                  <div className="caption">Режим подбора</div>
                  <div className="toggle settings-wave-toggle" role="group" aria-label="Режим волны">
                    {WAVE_MODES.map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        aria-pressed={waveMode === item.id}
                        disabled={waveStarting}
                        onClick={() => selectWaveMode(item.id)}
                      >
                        {item.label}
                      </button>
                    ))}
                  </div>
                  <div className="meta" style={{ fontSize: 12 }}>
                    {activeWaveModeMeta.hint}
                  </div>
                </div>

                <div className="field-group settings-wave-field">
                  <label className="caption" htmlFor="cfg-wave-recent-hours">
                    Не повторять треки за
                  </label>
                  <select
                    id="cfg-wave-recent-hours"
                    className="field"
                    style={{ maxWidth: 240 }}
                    value={waveRecentHours}
                    onChange={(e) => setWaveRecentHours(Number(e.target.value))}
                  >
                    {WAVE_RECENT_PRESETS.map((preset) => (
                      <option key={preset.hours} value={preset.hours}>
                        {preset.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </div>
          </section>
        )}

        <section className="settings-section">
          <div className={isFirstSetup ? '' : 'settings-row'}>
            <div className="settings-row-info" style={isFirstSetup ? { marginBottom: 10 } : undefined}>
              <h2 className="h3">Оформление</h2>
              <p className="meta" style={{ fontSize: 13 }}>
                Тема окна и интерфейса
              </p>
            </div>
            <div className="settings-row-control">
              <div className="toggle" role="group" aria-label="Выбор темы">
                {(
                  [
                    { id: 'auto', label: `Системная (${osDark ? 'Carbon' : 'Field'})` },
                    { id: 'carbon', label: 'Carbon' },
                    { id: 'field', label: 'Field' },
                  ] as { id: ThemeMode; label: string }[]
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    aria-pressed={theme === opt.id}
                    onClick={() => setTheme(opt.id)}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </section>

        <section className="settings-section">
          <div className={isFirstSetup ? '' : 'settings-row'}>
            <div className="settings-row-info" style={isFirstSetup ? { marginBottom: 10 } : undefined}>
              <h2 className="h3">Приложение</h2>
              <p className="meta" style={{ fontSize: 13 }}>
                Поведение окна и работа в фоне
              </p>
            </div>
            <div className="settings-row-control">
              <div className="settings-switch-row">
                <div>
                  <div style={{ fontSize: 14, fontWeight: 500 }}>Сворачивать в трей при закрытии</div>
                  <div className="meta" style={{ fontSize: 12, marginTop: 2 }}>
                    Воспроизведение и медиа-клавиши продолжают работать в фоне
                  </div>
                </div>
                <button
                  type="button"
                  role="switch"
                  className="switch"
                  aria-checked={minimizeToTray}
                  aria-label="Сворачивать в трей при закрытии"
                  onClick={() => setMinimizeToTray(!minimizeToTray)}
                />
              </div>

              {!isFirstSetup && sidecarAvailable === true && health && (
                <div className="settings-switch-row">
                  <div style={{ minWidth: 0 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 14, fontWeight: 500 }}>
                      <span className={`status-dot ${health.navidrome_db_ok && health.worker_running ? 'ok' : 'warn'}`} />
                      <span>Сервис расширений v{health.version}</span>
                    </div>
                    <div className="meta tnum" style={{ fontSize: 12, marginTop: 2 }}>
                      В базе {pluralizeRu(health.tracks_count, 'трек', 'трека', 'треков')}
                      {health.queued_jobs > 0 ? `, в очереди: ${health.queued_jobs}` : ''}
                    </div>
                  </div>
                  <button
                    type="button"
                    className="btn-outline btn-sm"
                    disabled={scanningLibrary}
                    onClick={() => void handleStartScan()}
                  >
                    {scanningLibrary ? 'Запуск...' : 'Сканировать библиотеку'}
                  </button>
                </div>
              )}

              {!isFirstSetup && sidecarAvailable === false && (
                <div className="settings-switch-row">
                  <div style={{ minWidth: 0 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 14, fontWeight: 500 }}>
                      <span className="status-dot warn" />
                      <span>Сервис расширений недоступен</span>
                    </div>
                    <div className="meta" style={{ fontSize: 12, marginTop: 2 }}>
                      {sidecarError || 'Не удалось связаться с /api/health'}
                    </div>
                  </div>
                  <button
                    type="button"
                    className="btn-outline btn-sm"
                    disabled={checkingSidecar}
                    onClick={() => {
                      setCheckingSidecar(true);
                      void refreshHealth().finally(() => setCheckingSidecar(false));
                    }}
                  >
                    {checkingSidecar ? 'Проверка...' : 'Проверить'}
                  </button>
                </div>
              )}

              {cacheStats && (
                <div className="settings-switch-row">
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontSize: 14, fontWeight: 500 }}>
                      Кеш обложек и предзагрузки
                    </div>
                    <div className="meta tnum" style={{ fontSize: 12, marginTop: 2 }}>
                      Занято {formatBytes(cacheStats.totalBytes)} из {formatBytes(cacheStats.limitBytes)}
                      {cacheStats.coversCount > 0 || cacheStats.tracksCount > 0
                        ? ` (обложки: ${cacheStats.coversCount}, треки: ${cacheStats.tracksCount})`
                        : ''}
                    </div>
                  </div>
                  <button
                    type="button"
                    className="btn-outline btn-sm"
                    disabled={clearingCache || cacheStats.totalBytes === 0}
                    onClick={() => void handleClearCache()}
                  >
                    {clearingCache ? 'Очистка...' : 'Очистить кеш'}
                  </button>
                </div>
              )}

              {updaterState && (
                <div className="settings-switch-row">
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontSize: 14, fontWeight: 500 }}>
                      Обновления
                    </div>
                    <div className="meta tnum" style={{ fontSize: 12, marginTop: 2 }}>
                      {updaterState.status === 'checking'
                        ? 'Проверка обновлений...'
                        : updaterState.status === 'downloading'
                          ? `Загрузка v${updaterState.version ?? ''}: ${updaterState.percent ?? 0}%`
                          : updaterState.status === 'downloaded'
                            ? `Готово к установке: v${updaterState.version ?? ''}`
                            : updaterState.status === 'available'
                              ? `Найдена версия v${updaterState.version ?? ''}`
                              : updaterState.status === 'not-available'
                                ? `Версия v${updaterState.currentVersion} актуальна`
                                : updaterState.status === 'error'
                                  ? updaterState.error || 'Не удалось проверить обновления'
                                  : `Текущая версия v${updaterState.currentVersion}`}
                    </div>
                  </div>
                  {updaterState.status === 'downloaded' ? (
                    <button
                      type="button"
                      className="btn-outline btn-sm"
                      onClick={() => void window.myousic?.updater.installNow()}
                    >
                      Установить и перезапустить
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="btn-outline btn-sm"
                      disabled={
                        updaterState.status === 'checking' ||
                        updaterState.status === 'downloading'
                      }
                      onClick={() => void handleCheckUpdates()}
                    >
                      {updaterState.status === 'checking' ? 'Проверка...' : 'Проверить'}
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>
        </section>

        {!isFirstSetup && (
          <section className="settings-section">
            <div className="settings-row">
              <div className="settings-row-info">
                <h2 className="h3">Сброс данных</h2>
                <p className="meta" style={{ fontSize: 13 }}>
                  Удаляет сохранённый сервер, ключ и учётные данные
                </p>
              </div>
              <div className="settings-row-control">
                {!confirmReset ? (
                  <div>
                    <button
                      type="button"
                      className="btn-danger"
                      onClick={() => setConfirmReset(true)}
                    >
                      Сбросить подключение
                    </button>
                  </div>
                ) : (
                  <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
                    <button
                      type="button"
                      className="btn btn-danger-solid"
                      onClick={() => {
                        setConfirmReset(false);
                        resetConfig();
                        pushToast({ message: 'Локальные настройки очищены', tone: 'default' });
                      }}
                    >
                      Подтвердить сброс
                    </button>
                    <button
                      type="button"
                      className="btn-outline"
                      onClick={() => setConfirmReset(false)}
                    >
                      Отмена
                    </button>
                  </div>
                )}
              </div>
            </div>
          </section>
        )}
      </form>
    </div>
  );
};
