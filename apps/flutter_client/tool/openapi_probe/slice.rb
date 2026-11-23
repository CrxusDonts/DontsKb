# Extract representative operations and their transitive components without editing the source contract.
require 'yaml'
source, output = ARGV
abort 'usage: ruby slice.rb SOURCE OUTPUT' unless output
spec = YAML.load_file(source)
wanted = %w[currentUser listCaptures getAgentSnapshot]
paths = {}
spec.fetch('paths').each do |path, item|
  selected = item.select { |_method, op| op.is_a?(Hash) && wanted.include?(op['operationId']) }
  paths[path] = selected unless selected.empty?
end
found = paths.values.flat_map(&:values).map { |op| op['operationId'] }
abort "missing operations: #{wanted - found}" unless (wanted - found).empty?
result = spec.reject { |key, _| %w[paths components].include?(key) }
result['paths'] = paths
result['components'] = {}
queue = []
walk = lambda do |value|
  case value
  when Hash
    value.each { |key, v| key == '$ref' && v.is_a?(String) ? queue << v : walk.call(v) }
  when Array
    value.each { |v| walk.call(v) }
  end
end
walk.call(paths)
# Security requirements are named references rather than $ref values.
result['components']['securitySchemes'] = spec.fetch('components').fetch('securitySchemes')
seen = {}
until queue.empty?
  ref = queue.shift
  next if seen[ref]
  seen[ref] = true
  parts = ref.split('/')
  abort "unsupported reference: #{ref}" unless parts.length == 4 && parts[0] == '#' && parts[1] == 'components'
  category, name = parts[2..].map { |s| s.gsub('~1', '/').gsub('~0', '~') }
  item = spec.fetch('components').fetch(category).fetch(name)
  (result['components'][category] ||= {})[name] = item
  walk.call(item)
end
File.write(output, YAML.dump(result))
puts "#{found.join(', ')}; #{seen.length} referenced components"
