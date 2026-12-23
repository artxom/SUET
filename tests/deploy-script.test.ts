import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import dotenv from 'dotenv';
import { afterEach, describe, expect, it } from 'vitest';

const REPO_ROOT = path.resolve(import.meta.dirname, '..');
const DEPLOY_SH = path.join(REPO_ROOT, 'deploy.sh');

const tempDirs: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

function runBash(
  script: string,
  options: { cwd?: string; input?: string; env?: NodeJS.ProcessEnv } = {},
): { stdout: string; stderr: string; exitCode: number } {
  try {
    const stdout = execFileSync('bash', ['-c', script], {
      cwd: options.cwd ?? REPO_ROOT,
      input: options.input,
      encoding: 'utf8',
      env: { ...process.env, NO_COLOR: '1', ...(options.env ?? {}) },
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    return { stdout, stderr: '', exitCode: 0 };
  } catch (err) {
    const e = err as {
      status?: number;
      stdout?: string | Buffer;
      stderr?: string | Buffer;
    };
    return {
      stdout: typeof e.stdout === 'string' ? e.stdout : e.stdout?.toString('utf8') ?? '',
      stderr: typeof e.stderr === 'string' ? e.stderr : e.stderr?.toString('utf8') ?? '',
      exitCode: typeof e.status === 'number' ? e.status : 1,
    };
  }
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir && fs.existsSync(dir)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe('Linux One-Click Deploy Script (deploy.sh)', () => {
  it('exists, is executable, passes bash -n syntax check, and contains no destructive volume deletion', () => {
    expect(fs.existsSync(DEPLOY_SH)).toBe(true);
    const stat = fs.statSync(DEPLOY_SH);
    expect(stat.mode & 0o111).toBeGreaterThan(0);

    const syntaxCheck = runBash(`bash -n "${DEPLOY_SH}"`);
    expect(syntaxCheck.exitCode).toBe(0);

    const content = fs.readFileSync(DEPLOY_SH, 'utf8');
    expect(content).not.toMatch(/docker\s+compose[^\n]*down\s+[^\n]*-v\b/);
    expect(content).not.toMatch(/docker\s+volume\s+rm\b/);
    expect(content).not.toMatch(/rm\s+-rf[^\n]*(data\/vault|data\/runtime)/);
  });

  it('auto re-execs cleanly when invoked via POSIX sh (`sh deploy.sh --help`)', () => {
    const out = execFileSync('sh', [DEPLOY_SH, '--help'], {
      cwd: REPO_ROOT,
      encoding: 'utf8',
      env: { ...process.env, NO_COLOR: '1' },
    });
    expect(out).toContain('Linux 一键部署与运维脚本');
    expect(out).toContain('install|setup');
    expect(out).toContain('update');
    expect(out).toContain('doctor');
  });

  it('doctor command runs read-only with clean port labels and creates no runtime files', () => {
    const tmpRepo = makeTempDir('suet-deploy-doctor-');
    fs.copyFileSync(DEPLOY_SH, path.join(tmpRepo, 'deploy.sh'));
    fs.chmodSync(path.join(tmpRepo, 'deploy.sh'), 0o755);
    fs.copyFileSync(path.join(REPO_ROOT, 'package.json'), path.join(tmpRepo, 'package.json'));
    fs.mkdirSync(path.join(tmpRepo, 'server'), { recursive: true });
    fs.writeFileSync(path.join(tmpRepo, 'server/index.ts'), '// stub\n', 'utf8');

    const res = runBash('./deploy.sh doctor', { cwd: tmpRepo });
    expect(res.exitCode).toBe(0);
    expect(res.stdout).toContain('服务器部署环境体检报告 (doctor)');
    expect(res.stdout).not.toContain('80=[]');
    expect(res.stdout).not.toContain('443=[]');
    expect(res.stdout).toMatch(/80=\[(空闲|已占用)\]/);
    expect(fs.existsSync(path.join(tmpRepo, '.env'))).toBe(false);
    expect(fs.existsSync(path.join(tmpRepo, '.env.deploy'))).toBe(false);
  });

  it('validates and sanitizes domains, ports, and URLs strictly', () => {
    const res = runBash(`
      source "${DEPLOY_SH}"
      echo "D1=$(sanitize_domain 'HTTPS://AI.Example.EDU.CN:443/student')"
      echo "D2=$(sanitize_domain '  http://campus.shiep.edu.cn/  ')"
      is_valid_domain 'ai.example.edu.cn' && echo "VD_OK=1" || echo "VD_OK=0"
      is_valid_domain 'localhost' && echo "VD_LOCAL=1" || echo "VD_LOCAL=0"
      is_valid_domain 'bad.com;rm -rf /' && echo "VD_INJ=1" || echo "VD_INJ=0"
      is_valid_port '3001' && echo "VP_OK=1" || echo "VP_OK=0"
      is_valid_port '0' && echo "VP_ZERO=1" || echo "VP_ZERO=0"
      is_valid_port '70000' && echo "VP_HIGH=1" || echo "VP_HIGH=0"
      is_valid_http_url 'https://api.deepseek.com/v1' && echo "VU_OK=1" || echo "VU_OK=0"
      is_valid_http_url 'javascript:alert(1)' && echo "VU_BAD=1" || echo "VU_BAD=0"
    `);
    expect(res.exitCode).toBe(0);
    expect(res.stdout).toContain('D1=ai.example.edu.cn');
    expect(res.stdout).toContain('D2=campus.shiep.edu.cn');
    expect(res.stdout).toContain('VD_OK=1');
    expect(res.stdout).toContain('VD_LOCAL=0');
    expect(res.stdout).toContain('VD_INJ=0');
    expect(res.stdout).toContain('VP_OK=1');
    expect(res.stdout).toContain('VP_ZERO=0');
    expect(res.stdout).toContain('VP_HIGH=0');
    expect(res.stdout).toContain('VU_OK=1');
    expect(res.stdout).toContain('VU_BAD=0');
  });

  it('writes and parses .env safely with 0600 permissions, backup creation, and dotenv compatibility', () => {
    const tmpDir = makeTempDir('suet-deploy-env-');
    const envPath = path.join(tmpDir, '.env');
    const templatePath = path.join(REPO_ROOT, '.env.example');

    // First write from .env.example template with tricky characters ($, spaces, Chinese, #, quotes)
    const specialPass = 'Suet$2026 #Admin!';
    const specialProvider = '阿里云百炼 · 通义千问';
    const singleQuotedVal = `O'Brien lab`;
    const doubleQuotedVal = `say "hello" #1`;
    const firstWrite = runBash(
      `
      source "${DEPLOY_SH}"
      write_env_kv_file "${envPath}" "${templatePath}" \
        "DOMAIN=ai.example.edu.cn" \
        "PUBLIC_PORT=3001" \
        "APP_BIND_PREFIX=127.0.0.1:" \
        "ADMIN_PASSWORD=\${SPECIAL_PASS}" \
        "LLM_PROVIDER_NAME=\${SPECIAL_PROVIDER}" \
        "SINGLE_QUOTED_NOTE=\${SINGLE_QUOTED_VAL}" \
        "DOUBLE_QUOTED_NOTE=\${DOUBLE_QUOTED_VAL}" \
        "CUSTOM_KEEP=preserved-value"
      echo "GET_DOMAIN=$(env_get "${envPath}" DOMAIN)"
      echo "GET_PASS=$(env_get "${envPath}" ADMIN_PASSWORD)"
      echo "GET_PROV=$(env_get "${envPath}" LLM_PROVIDER_NAME)"
      echo "GET_SQ=$(env_get "${envPath}" SINGLE_QUOTED_NOTE)"
      echo "GET_DQ=$(env_get "${envPath}" DOUBLE_QUOTED_NOTE)"
    `,
      {
        env: {
          SPECIAL_PASS: specialPass,
          SPECIAL_PROVIDER: specialProvider,
          SINGLE_QUOTED_VAL: singleQuotedVal,
          DOUBLE_QUOTED_VAL: doubleQuotedVal,
        },
      },
    );
    expect(firstWrite.exitCode).toBe(0);
    expect(firstWrite.stdout).toContain('GET_DOMAIN=ai.example.edu.cn');
    expect(firstWrite.stdout).toContain(`GET_PASS=${specialPass}`);
    expect(firstWrite.stdout).toContain(`GET_PROV=${specialProvider}`);
    expect(firstWrite.stdout).toContain(`GET_SQ=${singleQuotedVal}`);
    expect(firstWrite.stdout).toContain(`GET_DQ=${doubleQuotedVal}`);

    // Verify 0600 permissions
    const mode = fs.statSync(envPath).mode & 0o777;
    expect(mode).toBe(0o600);

    // Verify Node's dotenv parses the exact same values without mangling $, quotes, or Chinese text
    const parsed = dotenv.parse(fs.readFileSync(envPath, 'utf8'));
    expect(parsed.DOMAIN).toBe('ai.example.edu.cn');
    expect(parsed.PUBLIC_PORT).toBe('3001');
    expect(parsed.APP_BIND_PREFIX).toBe('127.0.0.1:');
    expect(parsed.ADMIN_PASSWORD).toBe(specialPass);
    expect(parsed.LLM_PROVIDER_NAME).toBe(specialProvider);
    expect(parsed.SINGLE_QUOTED_NOTE).toBe(singleQuotedVal);
    expect(parsed.DOUBLE_QUOTED_NOTE).toBe(doubleQuotedVal);
    expect(parsed.CUSTOM_KEEP).toBe('preserved-value');

    // Second write modifies DOMAIN while preserving CUSTOM_KEEP & creating .env.bak.*
    const secondWrite = runBash(`
      source "${DEPLOY_SH}"
      write_env_kv_file "${envPath}" "${templatePath}" \
        "DOMAIN=new.example.edu.cn"
    `);
    expect(secondWrite.exitCode).toBe(0);

    const parsedAfter = dotenv.parse(fs.readFileSync(envPath, 'utf8'));
    expect(parsedAfter.DOMAIN).toBe('new.example.edu.cn');
    expect(parsedAfter.CUSTOM_KEEP).toBe('preserved-value');
    expect(parsedAfter.ADMIN_PASSWORD).toBe(specialPass);

    const backups = fs.readdirSync(tmpDir).filter((f) => f.startsWith('.env.bak.'));
    expect(backups.length).toBe(1);
    expect(fs.statSync(path.join(tmpDir, backups[0])).mode & 0o777).toBe(0o600);
  });

  it('completes dry-run deployment flows for Docker HTTPS, Native IP+Port, Localhost, and Native Nginx', () => {
    const dockerHttps = runBash(
      './deploy.sh install --mode docker --region china --domain ai.example.edu.cn --non-interactive --dry-run',
    );
    expect(dockerHttps.exitCode).toBe(0);
    expect(dockerHttps.stdout).toContain('国内镜像加速');
    expect(dockerHttps.stdout).toContain('docker compose --profile https up -d --build');
    expect(dockerHttps.stdout).toContain('https://ai.example.edu.cn/#/student');
    expect(dockerHttps.stdout).toContain('https://ai.example.edu.cn/#/admin');

    const nativeIp = runBash(
      './deploy.sh install --mode native --region overseas --access ip --port 8080 --non-interactive --dry-run',
    );
    expect(nativeIp.exitCode).toBe(0);
    expect(nativeIp.stdout).toContain('npm run build');
    expect(nativeIp.stdout).toContain('npm run smoke:dist');
    expect(nativeIp.stdout).toContain(':8080/#/student');

    const localProxy = runBash(
      './deploy.sh install --mode docker --access local --port 3001 --non-interactive --dry-run',
    );
    expect(localProxy.exitCode).toBe(0);
    expect(localProxy.stdout).toContain('127.0.0.1:3001');
    expect(localProxy.stdout).toContain('proxy_buffering off;');
    expect(localProxy.stdout).toContain('flush_interval -1');

    const nativeNginx = runBash(
      './deploy.sh install --mode native --domain helper.example.edu.cn --proxy nginx-host --non-interactive --dry-run',
    );
    expect(nativeNginx.exitCode).toBe(0);
    expect(nativeNginx.stdout).toContain('server_name helper.example.edu.cn;');
    expect(nativeNginx.stdout).toContain('X-Accel-Buffering no;');
    expect(nativeNginx.stdout).toContain('client_max_body_size 64m;');
  });

  it('runs interactive Q&A wizard smoothly via piped answers in dry-run mode', () => {
    // Answers: 1(china) -> 1(docker) -> 1(domain) -> campus.example.edu.cn -> 1(auto password) -> n(skip LLM) -> y(confirm)
    const answers = ['1', '1', '1', 'campus.example.edu.cn', '1', 'n', 'y', ''].join('\n');
    const res = runBash('./deploy.sh install --dry-run', { input: answers });
    expect(res.exitCode).toBe(0);
    expect(res.stdout).toContain('[1/5]');
    expect(res.stdout).toContain('[5/5]');
    expect(res.stdout).toContain('campus.example.edu.cn');
    expect(res.stdout).toContain('部署完成回执');
  });

  it('rejects invalid CLI options cleanly with non-zero exit code', () => {
    expect(
      runBash('./deploy.sh install --domain "bad domain" --non-interactive --dry-run').exitCode,
    ).not.toBe(0);
    expect(
      runBash('./deploy.sh install --access ip --port 99999 --non-interactive --dry-run').exitCode,
    ).not.toBe(0);
    expect(runBash('./deploy.sh install --mode invalid --dry-run').exitCode).not.toBe(0);
    expect(runBash('./deploy.sh --unknown-flag').exitCode).not.toBe(0);
  });

  it('Dockerfile and docker-compose.yml expose mirror build args, bind prefix, and CST timezone', () => {
    const dockerfile = fs.readFileSync(path.join(REPO_ROOT, 'Dockerfile'), 'utf8');
    const compose = fs.readFileSync(path.join(REPO_ROOT, 'docker-compose.yml'), 'utf8');

    expect(dockerfile).toContain('ARG NODE_IMAGE=node:22-alpine');
    expect(dockerfile).toContain('ARG NPM_REGISTRY=""');
    expect(compose).toContain('NPM_REGISTRY:');
    expect(compose).toContain('NODE_IMAGE:');
    expect(compose).toContain('APP_BIND_PREFIX');
    expect(compose).toContain('TZ: "${TZ:-Asia/Shanghai}"');
  });

  it('preserves existing valid privacy secret and avoids port 80 collision when switching to domain HTTPS', () => {
    const tmpRepo = makeTempDir('suet-deploy-preserve-');
    fs.copyFileSync(DEPLOY_SH, path.join(tmpRepo, 'deploy.sh'));
    fs.chmodSync(path.join(tmpRepo, 'deploy.sh'), 0o755);
    fs.copyFileSync(path.join(REPO_ROOT, 'package.json'), path.join(tmpRepo, 'package.json'));
    fs.copyFileSync(path.join(REPO_ROOT, '.env.example'), path.join(tmpRepo, '.env.example'));
    fs.mkdirSync(path.join(tmpRepo, 'server'), { recursive: true });
    fs.writeFileSync(path.join(tmpRepo, 'server/index.ts'), '// stub\n', 'utf8');

    const existingSecret = 'a'.repeat(64);
    fs.writeFileSync(
      path.join(tmpRepo, '.env'),
      `PUBLIC_PORT=80\nPRIVACY_ENCRYPTION_SECRET=${existingSecret}\nADMIN_PASSWORD=KeepMyPassword99\n`,
      { encoding: 'utf8', mode: 0o600 },
    );

    const res = runBash(
      './deploy.sh install --mode docker --domain ai.example.edu.cn --non-interactive --dry-run',
      { cwd: tmpRepo },
    );
    expect(res.exitCode).toBe(0);
    expect(res.stdout).toContain('保留已有隐私加密主密钥');
    expect(res.stdout).toContain('应用端口 : 127.0.0.1:3001');
    expect(res.stdout).not.toContain('应用端口 : 127.0.0.1:80');

    // Placeholder secret MUST be replaced
    fs.writeFileSync(
      path.join(tmpRepo, '.env'),
      'PRIVACY_ENCRYPTION_SECRET=demo-campus-privacy-key-please-change-in-prod\n',
      { encoding: 'utf8', mode: 0o600 },
    );
    const res2 = runBash(
      './deploy.sh install --mode docker --access ip --port 3001 --non-interactive --dry-run',
      { cwd: tmpRepo },
    );
    expect(res2.exitCode).toBe(0);
    expect(res2.stdout).toContain('已自动生成 256 位隐私加密主密钥');
  });
});
