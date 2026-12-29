{{/*
Publishing the gateway through the Kubernetes Gateway API (grpcRoute), with the
value names and the rendering of upstream OpenShell's chart (v0.1.14): a Gateway
when the chart creates one, a GRPCRoute for an HTTP or HTTPS listener, a TLSRoute
for TLS passthrough. Upstream's server.disableTls is "not gateway.tls.enabled" here.
*/}}

{{/* The Gateway the route attaches to: grpcRoute.gateway.name, else <fullname>. */}}
{{- define "openshell-driver-kyma.grpcRouteGatewayName" -}}
{{- default (include "openshell-driver-kyma.fullname" .) .Values.grpcRoute.gateway.name -}}
{{- end -}}

{{/*
The route's parentRefs entry. A chart-created Gateway is always in the release
namespace and has one listener; grpcRoute.gateway.namespace and sectionName
describe an existing Gateway only.
*/}}
{{- define "openshell-driver-kyma.grpcRouteParentRef" -}}
{{- $gateway := .Values.grpcRoute.gateway -}}
- name: {{ include "openshell-driver-kyma.grpcRouteGatewayName" . }}
  namespace: {{ ternary .Release.Namespace (default .Release.Namespace $gateway.namespace) $gateway.create }}
  {{- if and $gateway.sectionName (not $gateway.create) }}
  sectionName: {{ $gateway.sectionName | quote }}
  {{- end }}
{{- end -}}

{{/*
Labels of a chart-created Gateway: the chart's, without its selector labels. A
controller may copy a Gateway's labels to the pods it provisions (Istio's does),
and with the selector labels the gateway Service and the chart's NetworkPolicy
would select those pods too.
*/}}
{{- define "openshell-driver-kyma.grpcRouteGatewayLabels" -}}
{{- $labels := omit (include "openshell-driver-kyma.labels" . | fromYaml) "app.kubernetes.io/name" "app.kubernetes.io/instance" -}}
{{- toYaml (merge (dict "app.kubernetes.io/component" "gateway-api" "app.kubernetes.io/part-of" (include "openshell-driver-kyma.fullname" .)) $labels) -}}
{{- end -}}

{{/* Upstream's rule: v1 unless the cluster serves TLSRoute only as v1alpha2. */}}
{{- define "openshell-driver-kyma.tlsRouteApiVersion" -}}
{{- if or (.Capabilities.APIVersions.Has "gateway.networking.k8s.io/v1/TLSRoute") (not (.Capabilities.APIVersions.Has "gateway.networking.k8s.io/v1alpha2/TLSRoute")) -}}
gateway.networking.k8s.io/v1
{{- else -}}
gateway.networking.k8s.io/v1alpha2
{{- end -}}
{{- end -}}

{{/*
The ConfigMap (key ca.crt) a BackendTLSPolicy verifies the gateway against:
grpcRoute.backendTLSPolicy.caCertificateConfigMapName, else the chart CA's
(openshell-driver-kyma.gatewayCaConfigMapName).
*/}}
{{- define "openshell-driver-kyma.backendCaConfigMapName" -}}
{{- default (include "openshell-driver-kyma.gatewayCaConfigMapName" .) .Values.grpcRoute.backendTLSPolicy.caCertificateConfigMapName -}}
{{- end -}}

{{/*
"true" when the chart must write the chart CA's ConfigMap, else empty: the ingress
gateway (gatewayIngress) or a BackendTLSPolicy without a ConfigMap of the
operator's own verifies the gateway against it.
*/}}
{{- define "openshell-driver-kyma.backendCaWanted" -}}
{{- $policy := .Values.grpcRoute.backendTLSPolicy -}}
{{- if or .Values.gatewayIngress.enabled (and $policy.enabled (not $policy.caCertificateConfigMapName)) -}}true{{- end -}}
{{- end -}}

{{/*
Refuses grpcRoute values that cannot work. Upstream's checks (passthrough needs a
gateway that serves TLS and host names; an HTTPS listener needs a certificate; a
BackendTLSPolicy needs a gateway that serves TLS and takes no client certificate),
and this chart's own: types, the listener's protocol and port, a release that has
a gateway Service to route to, a route that would send plaintext to a gateway
that serves TLS, and a passthrough host name that is not on the certificate the
chart issues. openshell-driver-kyma.publishAuthGuard refuses a route to a gateway
that does not authenticate.
*/}}
{{- define "openshell-driver-kyma.grpcRouteGuards" -}}
{{- $route := .Values.grpcRoute -}}
{{- $gateway := $route.gateway -}}
{{- $listener := $gateway.listener -}}
{{- /* A string is always true in a template: "false" would publish the gateway. */ -}}
{{- $policy := $route.backendTLSPolicy -}}
{{- range $key, $v := dict "grpcRoute.enabled" $route.enabled "grpcRoute.gateway.create" $gateway.create "grpcRoute.backendTLSPolicy.enabled" $policy.enabled -}}
{{- if not (kindIs "bool" $v) -}}
{{- fail (printf "%s must be a boolean (true or false), got the %s %q." $key (kindOf $v) (toString $v)) -}}
{{- end -}}
{{- end -}}
{{- if $policy.enabled -}}
{{- if not .Values.gateway.tls.enabled -}}
{{- fail "grpcRoute.backendTLSPolicy requires gateway.tls.enabled=true: the policy makes a Gateway connect to the gateway pod with TLS, which the pod must serve." -}}
{{- end -}}
{{- if not .Values.gatewayService.enabled -}}
{{- fail "grpcRoute.backendTLSPolicy.enabled=true requires gatewayService.enabled=true: the policy targets this release's Service, which exposes the gateway's port only with gatewayService.enabled." -}}
{{- end -}}
{{- if .Values.gateway.tls.clientCa.enabled -}}
{{- fail "grpcRoute.backendTLSPolicy cannot be combined with gateway.tls.clientCa.enabled=true: a Gateway has no client certificate to present to the gateway pod. For client certificates use grpcRoute.gateway.listener.protocol=TLS (passthrough) without the policy." -}}
{{- end -}}
{{- end -}}
{{- if $route.enabled -}}
{{- if not (and .Values.gateway.enabled .Values.gatewayService.enabled) -}}
{{- fail "grpcRoute.enabled=true requires gateway.enabled=true and gatewayService.enabled=true: the route's backend is this release's Service, which exposes the gateway's port only with gatewayService.enabled." -}}
{{- end -}}
{{- $protocol := toString $listener.protocol -}}
{{- if not (has $protocol (list "HTTP" "HTTPS" "TLS")) -}}
{{- fail (printf "grpcRoute.gateway.listener.protocol must be HTTP, HTTPS or TLS (upper case), got %q: HTTP and HTTPS render a GRPCRoute, TLS a TLSRoute with passthrough." $protocol) -}}
{{- end -}}
{{- if not (kindIs "slice" $route.hostnames) -}}
{{- fail (printf "grpcRoute.hostnames must be a list of host names, got the %s %q." (kindOf $route.hostnames) (toString $route.hostnames)) -}}
{{- end -}}
{{- if not (has (toString $listener.allowedRoutes) (list "Same" "All")) -}}
{{- fail (printf "grpcRoute.gateway.listener.allowedRoutes must be Same or All, got %q." (toString $listener.allowedRoutes)) -}}
{{- end -}}
{{- $port := toString $listener.port -}}
{{- if not (and (regexMatch "^[1-9][0-9]{0,4}$" $port) (le (atoi $port) 65535)) -}}
{{- fail (printf "grpcRoute.gateway.listener.port must be an integer between 1 and 65535, got %q." $port) -}}
{{- end -}}
{{- if eq $protocol "TLS" -}}
{{- if not .Values.gateway.tls.enabled -}}
{{- fail "grpcRoute.gateway.listener.protocol=TLS: TLS passthrough requires gateway.tls.enabled=true, because the OpenShell gateway terminates the client's TLS itself." -}}
{{- end -}}
{{- if $policy.enabled -}}
{{- fail "grpcRoute.gateway.listener.protocol=TLS: TLS passthrough cannot use grpcRoute.backendTLSPolicy, because the client's TLS passes to the OpenShell gateway unopened; set grpcRoute.backendTLSPolicy.enabled=false." -}}
{{- end -}}
{{- if not $route.hostnames -}}
{{- fail "grpcRoute.gateway.listener.protocol=TLS: TLS passthrough requires grpcRoute.hostnames, the server names the Gateway routes by; they must be on the gateway's server certificate." -}}
{{- end -}}
{{- /* The client verifies the gateway's own certificate under the route's host name. The
chart issues that certificate with openshell-driver-kyma.pkiServerNames; a "*." name
covers one label, as in a certificate. */ -}}
{{- $names := include "openshell-driver-kyma.pkiServerNames" . | fromJson -}}
{{- $onCert := concat $names.base $names.dnsNames -}}
{{- $source := ternary "gateway.certManager.serverDnsNames" "gateway.sandboxJwt.serverDnsNames" (eq (toString .Values.gateway.certManager.enabled) "true") -}}
{{- range $route.hostnames -}}
{{- $host := toString . -}}
{{- $wildcard := printf "*.%s" (join "." (rest (splitList "." $host))) -}}
{{- if not (or (has $host $onCert) (and (not (hasPrefix "*." $host)) (has $wildcard $onCert))) -}}
{{- fail (printf "grpcRoute.hostnames entry %s is not in %s: with TLS passthrough the client verifies the gateway's own server certificate under that name, so list it there (a \"*.\" entry covers one label). An install that already has its certificate needs a new one for the name to take effect (docs/production-deployment.md, Gateway API routes)." $host $source) -}}
{{- end -}}
{{- end -}}
{{- else -}}
{{- if and $gateway.create (eq $protocol "HTTPS") (not $listener.tls.certificateRefs) -}}
{{- fail "grpcRoute.gateway.listener.tls.certificateRefs is required when grpcRoute.gateway.listener.protocol is HTTPS: name a kubernetes.io/tls Secret in the release namespace for the listener." -}}
{{- end -}}
{{- if and .Values.gateway.tls.enabled (not $policy.enabled) -}}
{{- fail (printf "grpcRoute.gateway.listener.protocol=%s makes the Gateway forward plaintext to the gateway Service, but gateway.tls.enabled=true: either set gateway.tls.enabled=false or enable grpcRoute.backendTLSPolicy so the Gateway re-encrypts (or use protocol TLS, which passes the client's TLS through)." $protocol) -}}
{{- end -}}
{{- end -}}
{{- end -}}
{{- end -}}
