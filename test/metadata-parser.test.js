import { test } from 'node:test';
import assert from 'node:assert/strict';

import { createJiti } from 'jiti';
const jiti = createJiti(import.meta.url);
const { SAPDiscoveryService } = await jiti.import('../src/services/sap-discovery.ts');

// parseMetadata is private; Object.create avoids the SAPClient/Logger/Config constructor deps
const service = Object.create(SAPDiscoveryService.prototype);

const UNPREFIXED = `<?xml version="1.0" encoding="utf-8"?>
<Edmx xmlns="http://docs.oasis-open.org/odata/ns/edmx" Version="4.0">
<DataServices>
<Schema Namespace="com.example.sap">
<EntityType Name="Product">
<Key><PropertyRef Name="Id"/></Key>
<Property Name="Id" Type="Edm.String" Nullable="false"/>
<Property Name="Name" Type="Edm.String" MaxLength="128"/>
<NavigationProperty Name="ToItems" Type="Collection(com.example.sap.Item)"/>
</EntityType>
<EntityType Name="Item">
<Key><PropertyRef Name="ProductId"/><PropertyRef Name="Seq"/></Key>
<Property Name="ProductId" Type="Edm.String"/>
<Property Name="Seq" Type="Edm.Int32"/>
</EntityType>
<EntitySet Name="Products" EntityType="com.example.sap.Product" sap:creatable="true" sap:updatable="true" sap:deletable="false" sap:addressable="true"/>
<EntitySet Name="Items" EntityType="com.example.sap.Item" sap:creatable="false" sap:updatable="false" sap:deletable="false" sap:addressable="true"/>
</Schema>
</DataServices>
</Edmx>`;

const PREFIXED = `<?xml version="1.0" encoding="utf-8"?>
<edmx:Edmx xmlns:edmx="http://docs.oasis-open.org/odata/ns/edmx" Version="4.0">
<edmx:DataServices>
<edm:Schema xmlns:edm="http://docs.oasis-open.org/odata/ns/edm" xmlns:sap="http://www.sap.com/Protocols/SAPData" Namespace="com.example.sap">
<edm:EntityType Name="Product">
<edm:Key><edm:PropertyRef Name="Id"/></edm:Key>
<edm:Property Name="Id" Type="Edm.String" Nullable="false"/>
<edm:Property Name="Name" Type="Edm.String" MaxLength="128"/>
<edm:NavigationProperty Name="ToItems" Type="Collection(com.example.sap.Item)"/>
</edm:EntityType>
<edm:EntityType Name="Item">
<edm:Key><edm:PropertyRef Name="ProductId"/><edm:PropertyRef Name="Seq"/></edm:Key>
<edm:Property Name="ProductId" Type="Edm.String"/>
<edm:Property Name="Seq" Type="Edm.Int32"/>
</edm:EntityType>
<edm:EntitySet Name="Products" EntityType="com.example.sap.Product" sap:creatable="true" sap:updatable="true" sap:deletable="false" sap:addressable="true"/>
<edm:EntitySet Name="Items" EntityType="com.example.sap.Item" sap:creatable="false" sap:updatable="false" sap:deletable="false" sap:addressable="true"/>
</edm:Schema>
</edmx:DataServices>
</edmx:Edmx>`;

test('parses classic unprefixed $metadata', () => {
    const metadata = service.parseMetadata(UNPREFIXED, 'v4');
    assert.equal(metadata.namespace, 'com.example.sap');
    assert.equal(metadata.entitySets.length, 2);
    assert.equal(metadata.entityTypes.length, 2);
    assert.deepEqual(
        metadata.entityTypes.map(et => [et.name, et.keys]),
        [['Product', ['Id']], ['Item', ['ProductId', 'Seq']]]
    );
});

test('parses namespace-prefixed edm: $metadata identically', () => {
    const prefixed = service.parseMetadata(PREFIXED, 'v4');
    const unprefixed = service.parseMetadata(UNPREFIXED, 'v4');
    assert.deepEqual(prefixed, unprefixed);
});
