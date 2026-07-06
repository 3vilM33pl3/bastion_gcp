import * as fs from "fs";
import * as pulumi from "@pulumi/pulumi";
import * as gcp from "@pulumi/gcp";

const config = new pulumi.Config();

const region = config.get("region") ?? "europe-west1";
const zone = config.get("zone") ?? `${region}-b`;
const machineType = config.get("machineType") ?? "e2-micro";
const adminUser = config.get("adminUser") ?? "olivier";
const sshPort = config.getNumber("sshPort") ?? 443;
const reverseTunnelPort = config.getNumber("reverseTunnelPort") ?? 10022;
const bastionDnsName = config.get("bastionDnsName") ?? "bastion.metatao.net";
const sshSourceRanges = config.getObject<string[]>("sshSourceRanges") ?? ["0.0.0.0/0"];
const sshPublicKeyPath = config.get("sshPublicKeyPath") ?? "keys/bastion-admin.pub";

const sshPublicKey = fs.existsSync(sshPublicKeyPath)
    ? fs.readFileSync(sshPublicKeyPath, "utf8").trim()
    : undefined;
const bastionSshTag = "bastion-ssh";

const network = new gcp.compute.Network("bastion-network", {
    autoCreateSubnetworks: false,
    description: "Dedicated network for the homelab fallback SSH bastion.",
});

const subnet = new gcp.compute.Subnetwork("bastion-subnet", {
    region,
    network: network.id,
    ipCidrRange: "10.250.0.0/24",
    privateIpGoogleAccess: true,
});

const staticIp = new gcp.compute.Address("bastion-ip", {
    region,
    description: "Static external address for the homelab fallback SSH bastion.",
});

const sshFirewall = new gcp.compute.Firewall("bastion-ssh", {
    network: network.name,
    description: "Allow SSH to the bastion on standard SSH and HTTPS-friendly ports.",
    sourceRanges: sshSourceRanges,
    targetTags: [bastionSshTag],
    allows: [{
        protocol: "tcp",
        ports: ["22", sshPort.toString()],
    }],
});

const startupScript = `#!/usr/bin/env bash
set -euo pipefail

apt-get update
apt-get install -y fail2ban autossh

id -u tunnel >/dev/null 2>&1 || useradd --create-home --shell /usr/sbin/nologin tunnel

mkdir -p /etc/ssh/sshd_config.d
cat >/etc/ssh/sshd_config.d/99-homelab-bastion.conf <<'SSHD'
Port 22
Port ${sshPort}
PasswordAuthentication no
KbdInteractiveAuthentication no
ChallengeResponseAuthentication no
PermitRootLogin no
PubkeyAuthentication yes
X11Forwarding no
AllowTcpForwarding yes
GatewayPorts no
AllowUsers ${adminUser} tunnel
SSHD

systemctl restart ssh || systemctl restart sshd
systemctl enable --now fail2ban || true
`;

const instanceMetadata: Record<string, string> = {
    "startup-script": startupScript,
    "enable-oslogin": "FALSE",
};

if (sshPublicKey) {
    instanceMetadata["ssh-keys"] = `${adminUser}:${sshPublicKey}`;
}

const instance = new gcp.compute.Instance("bastion", {
    machineType,
    zone,
    tags: [bastionSshTag],
    allowStoppingForUpdate: true,
    deletionProtection: true,
    labels: {
        role: "bastion",
        managed_by: "pulumi",
        project: "bastion-gcp",
    },
    bootDisk: {
        initializeParams: {
            image: "debian-cloud/debian-12",
            size: 10,
            type: "pd-standard",
        },
    },
    networkInterfaces: [{
        subnetwork: subnet.id,
        accessConfigs: [{
            natIp: staticIp.address,
        }],
    }],
    metadata: instanceMetadata,
});

export const bastionIp = staticIp.address;
export const bastionDns = bastionDnsName;
export const bastionSshPort = sshPort;
export const reverseTunnelListenPort = reverseTunnelPort;
export const bastionInstance = instance.name;
export const sshCommand = pulumi.interpolate`ssh -p ${sshPort} ${adminUser}@${staticIp.address}`;
