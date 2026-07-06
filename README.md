# GCP Homelab Fallback Bastion

This Pulumi project manages a cheap Google Cloud VM that can be used as a fallback SSH bastion when networks block WireGuard or direct homelab access.

The intended use is emergency or hostile-network access, not day-to-day homelab routing. WireGuard remains the primary path.

## What It Creates

- A dedicated VPC network and subnet for the bastion.
- A regional static external IP address.
- One `e2-micro` Debian 12 Compute Engine VM.
- A firewall rule allowing SSH on ports `22` and `443` from configured source ranges.
- Instance startup hardening:
  - password auth disabled;
  - keyboard-interactive auth disabled;
  - root login disabled;
  - SSH also listens on `443`;
  - `fail2ban` installed;
  - a restricted `tunnel` user is created for reverse tunnels.

The default DNS name is `bastion.metatao.net`. DNS is not created by this project; point it at the exported `bastionIp` after review/apply.

## Security Model

- Access is key-only. No passwords are configured.
- Private key material must never be committed.
- The public key path defaults to `keys/bastion-admin.pub`; `keys/` is git-ignored.
- `deletionProtection` is enabled on the VM to reduce accidental removal.
- `sshSourceRanges` defaults to `0.0.0.0/0` because this bastion is specifically for blocked/unknown networks. If a stable source IP range is available, narrow it before applying.

## Current Stack Defaults

The `dev` stack is configured for the `robot-motel` GCP project:

```yaml
gcp:project: robot-motel
robotmotel_gcp:region: europe-west1
robotmotel_gcp:zone: europe-west1-b
robotmotel_gcp:machineType: e2-micro
robotmotel_gcp:adminUser: olivier
robotmotel_gcp:bastionDnsName: bastion.metatao.net
robotmotel_gcp:sshPort: 443
robotmotel_gcp:reverseTunnelPort: 10022
robotmotel_gcp:sshPublicKeyPath: keys/bastion-admin.pub
robotmotel_gcp:sshSourceRanges:
  - 0.0.0.0/0
```

## Local Setup

```bash
npm ci
npm run build
```

Add the admin public key before previewing/applying access metadata:

```bash
mkdir -p keys
cp ~/.ssh/id_ed25519_sk_main.pub keys/bastion-admin.pub
```

If a different key is needed:

```bash
pulumi config set robotmotel_gcp:sshPublicKeyPath keys/other-admin.pub --stack dev
```

## Preview

Always preview before applying:

```bash
pulumi stack select dev
npm run preview
```

If GCP authentication has expired, refresh it first:

```bash
gcloud auth login olivier@robotmotel.com
gcloud config set project robot-motel
```

Do not run `pulumi up` until the preview has been reviewed.

## Apply

```bash
pulumi up --stack dev
```

After apply, get the IP:

```bash
pulumi stack output bastionIp --stack dev
```

Then point `bastion.metatao.net` at that IP.

## Access Patterns

Direct bastion SSH:

```bash
ssh -p 443 olivier@bastion.metatao.net
```

Reverse tunnel from monolith to the bastion:

```bash
ssh -N -R 127.0.0.1:10022:127.0.0.1:22 -p 443 tunnel@bastion.metatao.net
```

Example client SSH config for reaching monolith through the bastion tunnel:

```sshconfig
Host homelab-bastion
  HostName bastion.metatao.net
  Port 443
  User olivier

Host monolith-via-bastion
  HostName 127.0.0.1
  Port 10022
  User olivier
  ProxyJump homelab-bastion
```

Then connect with:

```bash
ssh monolith-via-bastion
```

## Validation

Run these locally before opening or merging changes:

```bash
npm ci
npm run build
npm run audit:high
npm run preview
```

`npm run audit:high` fails only for high and critical npm advisories. Moderate Pulumi transitive advisories may still be printed by npm but do not fail this gate.

## Operational Notes

- This project is still useful as a WireGuard fallback because SSH over TCP/443 is more likely to pass restrictive networks than WireGuard UDP.
- It should stay small and boring: one cheap VM, static IP, no unrelated services.
- The VM is not a replacement VPN. It is a break-glass SSH path.
- If the bastion is actively used, add a systemd-managed reverse tunnel on monolith in the homelab Ansible repo rather than running ad-hoc SSH commands by hand.
